/**
 * Agent Worker — runs inside an Electron utilityProcess.
 *
 * Receives query execution requests from main, runs the pi-agent-core Agent
 * with all tools, and streams events back. DB access is proxied through
 * the DatabaseProxy / DatabaseBridge layer.
 */

import fs from 'node:fs'
import path from 'node:path'
import type { AgentEvent, AgentMessage } from '@mariozechner/pi-agent-core'
import { Agent } from '@mariozechner/pi-agent-core'
import type { AssistantMessage as PiAssistantMessage, Message, UserMessage as PiUserMessage } from '@mariozechner/pi-ai'
import type {
  AgentWorkerRequest,
  AgentWorkerResponse,
  AgentWorkerQueryParams,
  DbProxyResponse,
} from '@/shared/worker-protocol'
import type { AgentStreamEventKind, AgentStreamEventPayloadMap } from '@/shared/ipc'
import { resolveModelFromSettings } from '@/shared/model/resolveModel'
import { initDatabaseProxy, handleDbResponse } from '../services/database/DatabaseProxy'
import { buildAgentTools } from '../services/agent/tools'

type AgentQueryStreamEvent = {
  [K in AgentStreamEventKind]: {
    kind: K
    payload: AgentStreamEventPayloadMap[K]
  }
}[AgentStreamEventKind]

const MAX_TOOL_PREVIEW_CHARS = 1600
const activeAbortControllers = new Map<string, AbortController>()

let workerConfig: { dbPath: string; userDataPath: string; cwd: string; providerToken?: string } | null = null

function limitPreview(value: string): string {
  if (value.length <= MAX_TOOL_PREVIEW_CHARS) return value
  return `${value.slice(0, MAX_TOOL_PREVIEW_CHARS)}…`
}

function stringifyPreview(value: unknown): string {
  if (typeof value === 'string') return limitPreview(value)
  try {
    return limitPreview(JSON.stringify(value, null, 2))
  } catch {
    return '[unserializable result]'
  }
}

function extractAssistantErrorMessage(message: unknown): string | null {
  if (!message || typeof message !== 'object') return null
  if (!('role' in message) || message.role !== 'assistant') return null
  if (!('errorMessage' in message) || typeof message.errorMessage !== 'string') return null
  const text = message.errorMessage.trim()
  return text || null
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
      name === 'note_write' || name === 'knowledge_create' || name === 'shell',
    )

    const systemPrompt = params.systemPrompt ?? [
      '你是 Doiy Agent。若知识库引用存在，必须优先基于引用内容回答。',
      '回答中不要编造未命中的事实；依据不足时明确说明未找到足够依据。',
      `你有以下工具可用：${toolNames.join('、')}。根据任务需要合理使用工具。`,
      hasWriteTools
        ? '你可以使用写入或命令工具，但必须谨慎操作并确认用户意图。'
        : '当前只提供只读工具；不要声称已经写入文件、创建知识或执行命令。',
      '回答尽量简洁，中文输出。',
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

    const piMessages: Message[] = []
    let syntheticTs = Date.now()
    for (const msg of messages) {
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

    const agent = new Agent({
      initialState: { systemPrompt, model, tools: agentTools, messages: piMessages },
      convertToLlm: (agentMessages: AgentMessage[]): Message[] => {
        return agentMessages.filter((m): m is Message =>
          typeof m === 'object' && m !== null && 'role' in m
          && (m.role === 'user' || m.role === 'assistant' || m.role === 'toolResult'),
        )
      },
      getApiKey: async () => prefs.token,
      toolExecution: 'parallel',
    })

    let fullText = ''
    const toolTimestamps = new Map<string, number>()
    let hasToolEvent = false
    let modelErrorMessage: string | null = null

    const emitEvent = (event: AgentQueryStreamEvent) => {
      send({ type: 'stream-event', id, event: { kind: event.kind, payload: event.payload } })
    }

    agent.subscribe((event: AgentEvent) => {
      switch (event.type) {
        case 'message_update': {
          const aEvent = event.assistantMessageEvent
          if (aEvent.type === 'text_delta') {
            fullText += aEvent.delta
            emitEvent({ kind: 'agent.query.delta', payload: { delta: aEvent.delta, fullText } })
          } else if (aEvent.type === 'toolcall_start') {
            hasToolEvent = true
            const partialCall = aEvent.partial.content[aEvent.contentIndex]
            const toolName = partialCall?.type === 'toolCall' ? partialCall.name : 'unknown'
            const toolCallId = partialCall?.type === 'toolCall' ? partialCall.id : `idx-${aEvent.contentIndex}`
            toolTimestamps.set(toolCallId, Date.now())
            emitEvent({ kind: 'agent.query.tool.start', payload: { toolCallId, toolName, state: 'input-streaming', inputPreview: '', startedAt: Date.now() } })
          } else if (aEvent.type === 'toolcall_delta') {
            hasToolEvent = true
            const partialCall = aEvent.partial.content[aEvent.contentIndex]
            const toolName = partialCall?.type === 'toolCall' ? partialCall.name : 'unknown'
            const toolCallId = partialCall?.type === 'toolCall' ? partialCall.id : `idx-${aEvent.contentIndex}`
            const argsPreview = partialCall?.type === 'toolCall' ? stringifyPreview(partialCall.arguments ?? {}) : ''
            emitEvent({ kind: 'agent.query.tool.delta', payload: { toolCallId, toolName, state: 'input-streaming', delta: aEvent.delta, inputPreview: argsPreview, startedAt: toolTimestamps.get(toolCallId) } })
          } else if (aEvent.type === 'toolcall_end') {
            hasToolEvent = true
            const call = aEvent.toolCall
            emitEvent({ kind: 'agent.query.tool.start', payload: { toolCallId: call.id, toolName: call.name, state: 'input-available', inputPreview: stringifyPreview(call.arguments), startedAt: toolTimestamps.get(call.id) } })
          }
          break
        }
        case 'tool_execution_end': {
          hasToolEvent = true
          const startedAt = toolTimestamps.get(event.toolCallId)
          const finishedAt = Date.now()
          if (event.isError) {
            const errorMessage = event.result?.content?.[0]?.type === 'text' ? event.result.content[0].text : 'Tool execution failed'
            emitEvent({ kind: 'agent.query.tool.error', payload: { toolCallId: event.toolCallId, toolName: event.toolName, state: 'error', inputPreview: '', error: { code: 'AGENT_TOOL_FAILED', message: errorMessage }, startedAt, finishedAt } })
          } else {
            const outputPreview = event.result?.content?.[0]?.type === 'text' ? limitPreview(event.result.content[0].text) : ''
            emitEvent({ kind: 'agent.query.tool.complete', payload: { toolCallId: event.toolCallId, toolName: event.toolName, state: 'result', inputPreview: '', outputPreview, result: event.result, startedAt, finishedAt } })
          }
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

    const abortHandler = () => agent.abort()
    abortController.signal.addEventListener('abort', abortHandler, { once: true })

    try {
      await agent.continue()
      await agent.waitForIdle()
    } finally {
      abortController.signal.removeEventListener('abort', abortHandler)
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

  if (msg.type === 'db-response') {
    handleDbResponse(msg as unknown as DbProxyResponse)
    return
  }

  const request = msg as unknown as AgentWorkerRequest

  switch (request.type) {
    case 'init':
      workerConfig = {
        dbPath: request.dbPath,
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

initDatabaseProxy((msg) => process.parentPort.postMessage(msg))
process.parentPort.on('message', (event) => handleMessage(event.data))
