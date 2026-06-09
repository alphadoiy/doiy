/**
 * Agent Worker — runs inside an Electron utilityProcess.
 *
 * Receives query execution requests from main, runs AgentHarness
 * with all tools, and streams events back.
 */

import fs from 'node:fs'
import path from 'node:path'
import { type AfterToolCallResult, type AgentEvent, type AgentMessage, AgentHarness, InMemorySessionRepo } from '@earendil-works/pi-agent-core'
import { NodeExecutionEnv } from '@earendil-works/pi-agent-core/node'
import type { AssistantMessage as PiAssistantMessage, Message, UserMessage as PiUserMessage } from '@earendil-works/pi-ai'
import type {
  AgentWorkerRequest,
  AgentWorkerResponse,
  AgentWorkerQueryParams,
} from '@/shared/worker-protocol'
import type { AgentStreamEventKind, AgentStreamEventPayloadMap, PiAgentMessageSnapshot, PiAgentStreamEvent } from '@/shared/ipc'
import { resolveModelFromSettings } from '@/shared/model/resolveModel'
import { isAgentEvent } from '../services/agent/agentHarnessEvents'
import { buildAgentTools } from '../services/agent/tools'
import { buildAvailableSkillsPrompt, expandSkillCommand } from '../services/skills'

type AgentQueryStreamEvent = {
  [K in AgentStreamEventKind]: {
    kind: K
    payload: AgentStreamEventPayloadMap[K]
  }
}[AgentStreamEventKind]

const activeAbortControllers = new Map<string, AbortController>()

let workerConfig: { userDataPath: string; cwd: string; providerToken?: string } | null = null

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null
}

function shellResultFailure(details: unknown): string | null {
  const record = asRecord(details)
  if (!record) return null
  if (record.failed === true || record.ok === false) {
    return typeof record.errorSummary === 'string' && record.errorSummary.trim()
      ? record.errorSummary.trim()
      : 'shell command failed'
  }
  const status = typeof record.status === 'string' ? record.status : ''
  const exitCode = typeof record.exitCode === 'number' ? record.exitCode : null
  if (status === 'failed' || status === 'terminated' || (exitCode !== null && exitCode !== 0)) {
    const stderr = typeof record.stderr === 'string' ? record.stderr.trim() : ''
    return [
      status === 'failed' ? 'process failed to start or crashed' : null,
      status === 'terminated' ? 'process terminated' : null,
      exitCode !== null && exitCode !== 0 ? `exit code ${exitCode}` : null,
      stderr ? stderr.split(/\r?\n/).slice(-4).join('\n') : null,
    ].filter(Boolean).join('\n')
  }
  return null
}

function shellFailureAfterToolCall(toolName: string, result: unknown): AfterToolCallResult | undefined {
  if (toolName !== 'shell' && toolName !== 'skill_action_run') return undefined
  const toolResult = asRecord(result)
  const details = toolResult?.details
  const errorSummary = shellResultFailure(details)
  if (!errorSummary) return undefined
  const detailsRecord = asRecord(details)
  const patchedDetails = detailsRecord
    ? { ...detailsRecord, ok: false, failed: true, errorSummary }
    : { ok: false, failed: true, errorSummary }
  return {
    details: patchedDetails,
    isError: true,
    content: [{ type: 'text', text: JSON.stringify(patchedDetails) }],
  }
}

function extractAssistantErrorMessage(message: unknown): string | null {
  if (!message || typeof message !== 'object') return null
  if (!('role' in message) || message.role !== 'assistant') return null
  if (!('errorMessage' in message) || typeof message.errorMessage !== 'string') return null
  const text = message.errorMessage.trim()
  return text || null
}

function toPiMessageSnapshot(message: AgentMessage): PiAgentMessageSnapshot {
  return message as unknown as PiAgentMessageSnapshot
}

function toPiMessageSnapshots(messages: AgentMessage[]): PiAgentMessageSnapshot[] {
  return messages.map(toPiMessageSnapshot)
}

function toPiAgentStreamEvent(event: AgentEvent): PiAgentStreamEvent {
  switch (event.type) {
    case 'agent_start':
      return { type: 'agent_start' }
    case 'agent_end':
      return { type: 'agent_end', messages: toPiMessageSnapshots(event.messages) }
    case 'turn_start':
      return { type: 'turn_start' }
    case 'turn_end':
      return { type: 'turn_end', message: toPiMessageSnapshot(event.message), toolResults: toPiMessageSnapshots(event.toolResults) }
    case 'message_start':
      return { type: 'message_start', message: toPiMessageSnapshot(event.message) }
    case 'message_update':
      return {
        type: 'message_update',
        assistantMessageEvent: event.assistantMessageEvent as unknown as { type: string; [key: string]: unknown },
        message: toPiMessageSnapshot(event.message),
      }
    case 'message_end':
      return { type: 'message_end', message: toPiMessageSnapshot(event.message) }
    case 'tool_execution_start':
      return { type: 'tool_execution_start', args: event.args, toolCallId: event.toolCallId, toolName: event.toolName }
    case 'tool_execution_update':
      return {
        type: 'tool_execution_update',
        args: event.args,
        partialResult: event.partialResult,
        toolCallId: event.toolCallId,
        toolName: event.toolName,
      }
    case 'tool_execution_end':
      return {
        type: 'tool_execution_end',
        isError: event.isError,
        result: event.result,
        toolCallId: event.toolCallId,
        toolName: event.toolName,
      }
  }
}

function send(msg: AgentWorkerResponse): void {
  process.parentPort.postMessage(msg)
}

function loadPreferences(): {
  providerName: string
  baseUrl: string
  token: string | undefined
  chatModel: string
  additionalWorkingDirectories: string[]
} {
  const prefsPath = path.join(workerConfig!.userDataPath, 'preferences.json')
  try {
    const raw = fs.readFileSync(prefsPath, 'utf8')
    const parsed = JSON.parse(raw) as Record<string, unknown>
      return {
        providerName: (parsed.provider_name as string) || 'openai',
        baseUrl: (parsed.provider_base_url as string) || '',
        token: workerConfig?.providerToken,
        chatModel: typeof parsed.chat_model === 'string' ? parsed.chat_model.trim() : '',
        additionalWorkingDirectories: Array.isArray(parsed.agent_additional_working_directories)
          ? (parsed.agent_additional_working_directories as string[]).filter((s) => typeof s === 'string')
        : [],
    }
  } catch {
      return {
        providerName: 'openai',
        baseUrl: '',
        token: workerConfig?.providerToken,
        chatModel: '',
        additionalWorkingDirectories: [],
      }
  }
}

async function executeQuery(id: string, params: AgentWorkerQueryParams): Promise<void> {
  const abortController = new AbortController()
  activeAbortControllers.set(id, abortController)

  try {
    const prefs = loadPreferences()
    const roots = [workerConfig!.cwd, ...prefs.additionalWorkingDirectories]
      .map((p) => path.resolve(p))
      .filter((p, i, arr) => arr.indexOf(p) === i)

    const agentTools = buildAgentTools(roots)
    const toolNames = agentTools.map((tool) => tool.name)
    const hasWriteTools = toolNames.some((name) =>
      name === 'note_write' || name === 'knowledge_create' || name === 'shell' || name === 'skill_action_run',
    )

    const systemPrompt = params.systemPrompt ?? [
      '你是 Doiy Agent。若知识库引用存在，必须优先基于引用内容回答。',
      '回答中不要编造未命中的事实；依据不足时明确说明未找到足够依据。',
      `你有以下工具可用：${toolNames.join('、')}。根据任务需要合理使用工具。`,
      hasWriteTools
        ? '你可以使用写入或命令工具，但必须谨慎操作并确认用户意图。'
        : '当前只提供只读工具；不要声称已经写入文件、创建知识或执行命令。',
      'Skill 链路规则：Skill 是本地文件夹。若用户点名或任务明显匹配某个 Skill，必须先调用 skill_use 加载该 Skill；如果当前 prompt 已包含 <doiy_skills> 或 <skill> 块，则说明 Skill 已加载，直接依据其中的 SKILL.md 使用 read/glob/rg、skill_action_run 或 shell 等工具继续。',
      '运行 Skill 脚本时，如果 runtimeManifest.actions 有合适动作，优先用 skill_action_run，并只传脚本参数 args，不要把 python/node/bash 或 entrypoint 放进 args。没有合适 action 时再用 shell；需要隔离执行、安装依赖或使用容器预置能力时，必须设置 envProfile="sandbox"，它会在受控运行容器中执行，不要把依赖安装到宿主系统。若缺少 Python 包，用 shell envProfile="sandbox" 执行 python -m pip install ... 安装到容器后重试；若缺少原生库，更新并重建 sandbox 镜像，不要安装到宿主系统。',
      '若 shell 结果 ok=false、failed=true 或 exitCode 非 0，必须把该步骤视为失败。交付文件前必须验证目标文件真实存在、大小合理；如果 PDF 没生成，不要声称完成 PDF。',
      '回答尽量简洁，中文输出。',
      buildAvailableSkillsPrompt(),
    ].join('\n')

    const modelId = params.modelId?.trim() || prefs.chatModel
    if (!modelId) {
      throw new Error('聊天模型未配置，请先到设置页填写模型 ID。')
    }
    const model = resolveModelFromSettings({
      providerName: prefs.providerName,
      modelId,
      baseUrl: prefs.baseUrl,
    })

    type ModelMsg = { role: 'system' | 'user' | 'assistant'; content: string }
    const messages: ModelMsg[] = params.modelMessages?.length
      ? params.modelMessages
      : [{ role: 'user', content: `问题：${params.question}` }]

    const promptIndex = (() => {
      for (let index = messages.length - 1; index >= 0; index -= 1) {
        if (messages[index]?.role === 'user') return index
      }
      return -1
    })()
    const rawPromptContent = promptIndex >= 0 ? messages[promptIndex].content : params.question
    let promptContent = rawPromptContent
    try {
      promptContent = expandSkillCommand(rawPromptContent)
    } catch {
      promptContent = rawPromptContent
    }
    const seedMessages = promptIndex >= 0 ? messages.filter((_, index) => index !== promptIndex) : messages
    const piMessages: Message[] = []
    let syntheticTs = Date.now()
    for (const msg of seedMessages) {
      if (msg.role === 'system') continue
      if (msg.role === 'user') {
        piMessages.push({ role: 'user', content: msg.content, timestamp: syntheticTs++ } satisfies PiUserMessage)
      } else {
        piMessages.push({
          role: 'assistant',
          content: [{ type: 'text', text: msg.content }],
          api: model.api,
          provider: model.provider,
          model: model.id,
          usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
          stopReason: 'stop',
          timestamp: syntheticTs++,
        } satisfies PiAssistantMessage)
      }
    }

    const sessionRepo = new InMemorySessionRepo()
    const harnessSession = await sessionRepo.create({ id })
    for (const message of piMessages) {
      await harnessSession.appendMessage(message)
    }
    const harness = new AgentHarness({
      activeToolNames: toolNames,
      env: new NodeExecutionEnv({ cwd: workerConfig!.cwd }),
      getApiKeyAndHeaders: async () => (prefs.token ? { apiKey: prefs.token } : undefined),
      model,
      session: harnessSession,
      systemPrompt,
      tools: agentTools,
    })
    const unsubscribeToolResult = harness.on('tool_result', async (event) => {
      const patch = shellFailureAfterToolCall(event.toolName, {
        content: event.content,
        details: event.details,
        isError: event.isError,
      })
      return patch
        ? {
            content: patch.content,
            details: patch.details,
            isError: patch.isError,
            terminate: patch.terminate,
          }
        : undefined
    })

    let fullText = ''
    let hasToolEvent = false
    let modelErrorMessage: string | null = null

    const emitEvent = (event: AgentQueryStreamEvent) => {
      send({ type: 'stream-event', id, event: { kind: event.kind, payload: event.payload } })
    }

    const unsubscribe = harness.subscribe((event) => {
      if (!isAgentEvent(event)) return
      emitEvent({ kind: 'agent.query.pi.event', payload: { event: toPiAgentStreamEvent(event) } })
      switch (event.type) {
        case 'message_update': {
          const aEvent = event.assistantMessageEvent
          if (aEvent.type === 'text_delta') {
            fullText += aEvent.delta
          } else if (aEvent.type === 'toolcall_start' || aEvent.type === 'toolcall_delta' || aEvent.type === 'toolcall_end') {
            hasToolEvent = true
          }
          break
        }
        case 'tool_execution_end': {
          hasToolEvent = true
          break
        }
        case 'message_end':
        case 'turn_end':
          modelErrorMessage = extractAssistantErrorMessage(event.message) ?? modelErrorMessage
          break
        default:
          break
      }
    })

    const abortHandler = () => { void harness.abort() }
    abortController.signal.addEventListener('abort', abortHandler, { once: true })

    try {
      await harness.prompt(promptContent)
      await harness.waitForIdle()
    } finally {
      abortController.signal.removeEventListener('abort', abortHandler)
      unsubscribe()
      unsubscribeToolResult()
    }

    if (modelErrorMessage) {
      throw new Error(`MODEL_API_ERROR: ${modelErrorMessage}`)
    }

    const trimmedText = fullText.trim()
    if (!trimmedText && !hasToolEvent) {
      throw new Error('MODEL_EMPTY_RESPONSE: No text delta or tool events were emitted.')
    }

    if (!trimmedText) {
      throw new Error('MODEL_EMPTY_RESPONSE: The model finished without a final answer.')
    }

    const answer = trimmedText
    send({ type: 'query-complete', id, result: { answer, citations: [], runId: params.runId } })
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    send({ type: 'query-error', id, error: { code: 'AGENT_QUERY_FAILED', message } })
  } finally {
    activeAbortControllers.delete(id)
  }
}

function handleMessage(message: unknown): void {
  if (!message || typeof message !== 'object') return
  const msg = message as Record<string, unknown>

  const request = msg as unknown as AgentWorkerRequest

  switch (request.type) {
    case 'init':
      workerConfig = {
        userDataPath: request.userDataPath,
        cwd: request.cwd,
        providerToken: request.providerToken ?? undefined,
      }
      send({ type: 'ready' })
      break
    case 'execute-query':
      void executeQuery(request.id, request.params)
      break
    case 'cancel-query': {
      const controller = activeAbortControllers.get(request.id)
      if (controller) controller.abort('cancelled')
      break
    }
    case 'update-provider-token':
      if (workerConfig) {
        workerConfig.providerToken = request.providerToken ?? undefined
      }
      break
  }
}

process.parentPort.on('message', (event) => handleMessage(event.data))
