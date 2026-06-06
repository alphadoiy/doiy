import path from 'node:path'
import type { App } from 'electron'
import type { AssistantMessage as PiAssistantMessage, Message, UserMessage as PiUserMessage } from '@earendil-works/pi-ai'
import { type AfterToolCallResult, type AgentEvent, type AgentMessage, AgentHarness, InMemorySessionRepo } from '@earendil-works/pi-agent-core'
import { NodeExecutionEnv } from '@earendil-works/pi-agent-core/node'
import type { AgentStreamEventKind, AgentStreamEventPayloadMap, PiAgentMessageSnapshot, PiAgentStreamEvent, PiToolApprovalRequest } from '@/shared/ipc'
import { asRecord, truncateText } from '@/shared/textPreview'
import { getDatabase } from '../database'
import { getLogger } from '../logging/LoggerService'
import { loadAgentWorkspaceSettings } from '../preferences/PreferenceService'
import type { HybridSearchService } from '../retrieval/HybridSearchService'
import { buildAvailableSkillsPrompt, expandSkillCommand } from '../skills'
import { isAgentEvent } from './agentHarnessEvents'
import { resolveModelConfig } from './PiModelResolver'
import { evaluateToolApproval, getToolApprovalCacheKey } from './toolApprovalPolicy'
import { buildAgentTools, createDefaultToolRegistry } from './tools'
import type { AgentCitation, AgentQueryRequest, AgentQueryResult, DoiyActivatedSkillContext } from './types'

const MAX_CITATIONS = 5
const MAX_AGENT_LOG_CHARS = 4000

type AgentQueryStreamEvent = {
  [K in AgentStreamEventKind]: {
    kind: K
    payload: AgentStreamEventPayloadMap[K]
  }
}[AgentStreamEventKind]

type ExecuteOptions = {
  abortSignal?: AbortSignal
  onEvent?: (event: AgentQueryStreamEvent) => void
  onPiEvent?: (event: PiAgentStreamEvent) => void
  onApprovalRequired?: (
    request: PiToolApprovalRequest,
  ) => Promise<{ approved: boolean; reason?: string }>
  allowedWriteTools?: string[]
  enableWriteTools?: boolean
  skipKnowledgeRetrieval?: boolean
  systemPrompt?: string
  systemPromptAppend?: string
  thinkingEnabled?: boolean
  modelId?: string
  modelMessages?: Array<{
    role: 'system' | 'user' | 'assistant'
    content: string
  }>
  initialActivatedSkills?: DoiyActivatedSkillContext[]
}

type ModelMessageInput = { role: 'system' | 'user' | 'assistant'; content: string }

function buildNoEvidenceAnswer(question: string): string {
  return `当前索引范围未找到足够依据来回答「${question}」。请缩小范围、补充文档，或等待索引完成后再试。`
}

function clipForLog(value: string): string {
  return truncateText(value, MAX_AGENT_LOG_CHARS)
}

function normalizeModelMessages(messages: ModelMessageInput[]): ModelMessageInput[] {
  const normalized: ModelMessageInput[] = []
  for (const message of messages) {
    const content = message.content.trim()
    if (!content) continue
    const last = normalized[normalized.length - 1]
    if (last && last.role === message.role && last.content === content) continue
    normalized.push({ role: message.role, content })
  }
  return normalized
}

function flattenWorkspaceRoots(baseCwd: string, additionalWorkingDirectories: string[]): string[] {
  return [baseCwd, ...additionalWorkingDirectories]
    .map((item) => path.resolve(item))
    .filter((item, index, arr) => arr.indexOf(item) === index)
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
  if (toolName !== 'shell') return undefined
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
      return {
        type: 'tool_execution_start',
        args: event.args,
        toolCallId: event.toolCallId,
        toolName: event.toolName,
      }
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

export class AgentQueryEngine {
  private readonly logger = getLogger('agent.query')

  constructor(
    private readonly app: App,
    private readonly hybridSearchService: HybridSearchService,
  ) {}

  async execute(request: AgentQueryRequest, runId: string, options?: ExecuteOptions): Promise<AgentQueryResult> {
    const question = request.question.trim()
    if (!question) {
      throw new Error('Question is required.')
    }

    try {
      const skipKnowledgeRetrieval = options?.skipKnowledgeRetrieval === true
      const resolvedMode: 'global' | 'focused' = request.mode === 'focused' ? 'focused' : 'global'
      const retrievalResult = skipKnowledgeRetrieval
        ? {
            chunks: [],
            citations: [],
            searchMeta: {
              model: '',
              topK: 0,
              scope: resolvedMode,
              recall: { vector: 0, fts: 0 },
              fusion: { strategy: 'rrf' as const, rrfK: 60, candidateCount: 0 },
              rerankModel: '',
              rerankLatencyMs: 0,
            },
          }
        : await this.hybridSearchService.search({
            question,
            mode: resolvedMode,
            contextDocumentIds: request.contextDocumentIds,
            topK: MAX_CITATIONS,
          })

      const citations = retrievalResult.citations.map((citation) => ({
        chunkId: citation.chunkId,
        documentId: citation.documentId,
        documentName: citation.documentName,
        startOffset: citation.startOffset,
        endOffset: citation.endOffset,
        offsetScope: citation.offsetScope,
        page: citation.page,
        paragraph: citation.paragraph,
        quote: citation.quote,
      })) satisfies AgentCitation[]

      options?.onEvent?.({
        kind: 'agent.query.meta',
        payload: { citations },
      })

      if (!skipKnowledgeRetrieval && citations.length === 0) {
        const answer = buildNoEvidenceAnswer(question)
        return { answer, citations: [], runId }
      }

      const knowledgeContext = retrievalResult.chunks
        .slice(0, 5)
        .map((chunk, index) => `[${index + 1}] ${chunk.documentName}${chunk.page ? ` 第${chunk.page}页` : chunk.paragraph ? ` 第${chunk.paragraph}段` : ''}\n${chunk.content}`)
        .join('\n\n')

      const workspace = loadAgentWorkspaceSettings(this.app)
      const roots = flattenWorkspaceRoots(process.cwd(), workspace.additionalWorkingDirectories)
      const searchService = this.hybridSearchService
      const agentTools = buildAgentTools(roots, {
        allowedWriteTools: options?.allowedWriteTools,
        enableWriteTools: options?.enableWriteTools,
        getSearchService: () => searchService,
      })
      const toolNames = agentTools.map((t) => t.name)
      const hasWriteTools = toolNames.some((n) => n === 'note_write' || n === 'shell' || n === 'knowledge_create')
      const baseSystemPrompt = options?.systemPrompt ?? [
        '你是 Doiy Agent。若知识库引用存在，必须优先基于引用内容回答。',
        '回答中不要编造未命中的事实；依据不足时明确说明未找到足够依据。',
        `你有以下工具可用：${toolNames.join('、')}。根据任务需要合理使用工具。`,
        hasWriteTools
          ? '你可以使用写入工具来创建笔记、文档或执行命令，但请谨慎操作，执行前确认用户意图。'
          : '当需要读取本地文件时，可以调用只读工具，但绝不能提出写操作。',
        'Skill 链路规则：Skill 是本地文件夹。若用户点名或任务明显匹配某个 Skill，必须先调用 skill_use 加载该 Skill；如果当前 prompt 已包含 <doiy_skills> 或 <skill> 块，则说明 Skill 已加载，直接依据其中的 SKILL.md 使用 read/glob/rg/shell 等普通工具继续。不要只口头提到 Skill，也不要绕过已加载的 Skill 指令直接执行 shell。',
        '生成 PDF、HTML、图片、表格或其他文件产物时，必须通过 shell 在工作区或 .doiy/runtime/artifacts/skills 下创建真实文件；不要用 note_write 或 knowledge_create 保存中间 HTML、临时文件或最终产物。note_write 只用于用户明确要求创建/更新笔记。',
        '运行 Skill 附带脚本时使用 shell，并优先按 SKILL.md、README、package manifest 或脚本 --help 中的说明执行。若脚本需要 Python 共享沙箱依赖，可在 shell 中使用 envProfile="python-sandbox"。命令报错时根据 stderr/stdout 调整路径、参数或依赖安装步骤继续推进。',
        'shell 命令可能 30 秒软超时并返回 processId；这表示进程仍在运行。先用 shell action="observe" 查看 stdout/stderr 和完成状态，再决定继续等待、终止或调整命令，避免重复启动同一长任务。若 shell 结果 ok=false、failed=true 或 exitCode 非 0，必须把该步骤视为失败。',
        '交付文件前必须用 shell/read 验证目标文件真实存在、大小合理，并确认工具返回 artifacts 中包含最终文件；如果 PDF 没生成，不要声称完成 PDF，只能说明已生成的替代产物和失败原因。',
        '回答尽量简洁，中文输出。',
        buildAvailableSkillsPrompt(),
      ].join('\n')
      const systemPrompt = options?.systemPromptAppend?.trim()
        ? `${baseSystemPrompt}\n\n${options.systemPromptAppend.trim()}`
        : baseSystemPrompt

      const modelMessages: ModelMessageInput[] = options?.modelMessages?.length
        ? options.modelMessages
        : [{ role: 'user', content: `问题：${question}\n\n可用引用：\n${knowledgeContext}` }]
      const messages = normalizeModelMessages(modelMessages)

      this.logger.info({
        runId,
        mode: request.mode ?? 'global',
        contextDocumentIds: request.contextDocumentIds ?? [],
        citationCount: citations.length,
        retrievalModel: retrievalResult.searchMeta.model,
      }, 'query start')

      const { model, apiKey } = resolveModelConfig(this.app, options?.modelId)
      this.logger.info({
        runId,
        model: model.id,
        requestedModel: options?.modelId,
        toolNames: agentTools.map((t) => t.name),
        roots,
        system: clipForLog(systemPrompt),
        messages: messages.map((message) => ({ role: message.role, content: clipForLog(message.content) })),
      }, 'model request')

      const promptIndex = (() => {
        for (let index = messages.length - 1; index >= 0; index -= 1) {
          if (messages[index]?.role === 'user') return index
        }
        return -1
      })()
      const rawPromptContent = promptIndex >= 0 ? messages[promptIndex].content : question
      let promptContent = rawPromptContent
      try {
        promptContent = expandSkillCommand(rawPromptContent)
      } catch (error) {
        this.logger.warn({
          error: error instanceof Error ? error.message : String(error),
          runId,
        }, 'skill command expansion failed')
      }
      const seedMessages = promptIndex >= 0 ? messages.filter((_, index) => index !== promptIndex) : messages
      const piMessages: Message[] = []
      let syntheticTimestamp = Date.now()
      for (const message of seedMessages) {
        if (message.role === 'system') continue
        if (message.role === 'user') {
          piMessages.push({ role: 'user', content: message.content, timestamp: syntheticTimestamp++ } satisfies PiUserMessage)
        } else {
          piMessages.push({
            role: 'assistant',
            content: [{ type: 'text', text: message.content }],
            api: model.api,
            provider: model.provider,
            model: model.id,
            usage: {
              input: 0,
              output: 0,
              cacheRead: 0,
              cacheWrite: 0,
              totalTokens: 0,
              cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
            },
            stopReason: 'stop',
            timestamp: syntheticTimestamp++,
          } satisfies PiAssistantMessage)
        }
      }

      let fullText = ''
      let finalText = ''
      let terminalErrorMessage: string | null = null
      let hasToolEvent = false
      const registry = createDefaultToolRegistry()
      const approvedToolApprovalKeys = new Set<string>()

      const sessionRepo = new InMemorySessionRepo()
      const harnessSession = await sessionRepo.create({ id: runId })
      for (const message of piMessages) {
        await harnessSession.appendMessage(message)
      }
      const harness = new AgentHarness({
        activeToolNames: toolNames,
        env: new NodeExecutionEnv({ cwd: process.cwd() }),
        getApiKeyAndHeaders: async () => (apiKey ? { apiKey } : undefined),
        model,
        session: harnessSession,
        systemPrompt,
        thinkingLevel: options?.thinkingEnabled ? 'medium' : 'off',
        tools: agentTools,
      })

      const unsubscribeToolCall = harness.on('tool_call', async (event) => {
        const manifest = registry.get(event.toolName)
        if (!manifest) return undefined
        const approvalDecision = evaluateToolApproval(manifest, event.input, approvedToolApprovalKeys)
        if (approvalDecision.action === 'allow') return undefined
        if (!options?.onApprovalRequired) {
          throw new Error('AGENT_REQUIRES_APPROVAL: This query requested a tool that requires user approval.')
        }
        const requestApproval: PiToolApprovalRequest = {
          approvalId: `approval-${event.toolCallId}`,
          kind: 'tool-call',
          reason: manifest.humanIntervention === 'always'
            ? `Tool "${event.toolName}" is marked as always requiring approval.`
            : `Tool "${event.toolName}" requires user review before execution.`,
          riskLevel: manifest.riskLevel,
          args: event.input,
          toolCallId: event.toolCallId,
          toolName: event.toolName,
        }
        const decision = await options.onApprovalRequired(requestApproval)
        if (decision.approved) {
          const cacheKey = getToolApprovalCacheKey(manifest, event.input)
          if (cacheKey) approvedToolApprovalKeys.add(cacheKey)
          return undefined
        }
        return {
          block: true,
          reason: decision.reason?.trim() || 'User rejected this tool call.',
        }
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

      const handleAgentEvent = (event: AgentEvent): void => {
        switch (event.type) {
          case 'message_update': {
            const streamEvent = event.assistantMessageEvent
            if (streamEvent.type === 'text_delta') {
              fullText += streamEvent.delta
            } else if (
              streamEvent.type === 'toolcall_start'
              || streamEvent.type === 'toolcall_delta'
              || streamEvent.type === 'toolcall_end'
            ) {
              hasToolEvent = true
            }
            break
          }
          case 'message_end': {
            if (event.message.role !== 'assistant') break
            const content = Array.isArray(event.message.content)
              ? event.message.content
                  .filter((part): part is { type: 'text'; text: string } =>
                    Boolean(asRecord(part) && asRecord(part)?.type === 'text' && typeof asRecord(part)?.text === 'string'),
                  )
                  .map((part) => part.text)
                  .join('')
              : ''
            finalText = content.trim() || finalText
            if (event.message.errorMessage) {
              terminalErrorMessage = event.message.errorMessage
            }
            break
          }
          case 'tool_execution_start':
          case 'tool_execution_update':
          case 'tool_execution_end':
            hasToolEvent = true
            break
          default:
            break
        }
      }

      const unsubscribe = harness.subscribe((event) => {
        if (!isAgentEvent(event)) return
        options?.onPiEvent?.(toPiAgentStreamEvent(event))
        handleAgentEvent(event)
      })
      const abortHandler = () => { void harness.abort() }
      options?.abortSignal?.addEventListener('abort', abortHandler, { once: true })
      try {
        await harness.prompt(promptContent)
        await harness.waitForIdle()
      } finally {
        options?.abortSignal?.removeEventListener('abort', abortHandler)
        unsubscribe()
        unsubscribeToolCall()
        unsubscribeToolResult()
      }

      if (terminalErrorMessage) {
        throw new Error(`DOIY_AGENT_RUNTIME_ERROR: ${terminalErrorMessage}`)
      }

      const trimmedText = finalText || fullText.trim()
      if (!trimmedText && !hasToolEvent) {
        const answer = '模型本轮没有返回内容，也没有发起工具调用。请重试一次，或换一个更明确的请求。'
        this.persistCitations(runId, citations)
        this.logger.warn({ runId, citationCount: citations.length }, 'model returned empty response without tool events')
        return { answer, citations, runId }
      }

      if (!trimmedText) {
        this.persistCitations(runId, citations)
        this.logger.warn({ runId, citationCount: citations.length }, 'model returned empty final answer after tool events')
        return { answer: '', citations, runId }
      }

      const answer = trimmedText
      this.persistCitations(runId, citations)
      this.logger.info({ runId, answerLength: answer.length, citationCount: citations.length }, 'query complete')
      return { answer, citations, runId }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      this.logger.error({ runId, message }, 'query failed')
      throw error
    }
  }

  private persistCitations(runId: string, citations: AgentCitation[]): void {
    if (citations.length === 0) return
    const db = getDatabase()
    const now = Date.now()
    const insert = db.prepare(`
      INSERT INTO citations (
        id, answer_run_id, chunk_id, document_id, start_offset, end_offset, offset_scope, page, paragraph, quote, created_at
      ) VALUES (lower(hex(randomblob(16))), ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    const tx = db.transaction((items: AgentCitation[]) => {
      for (const citation of items) {
        insert.run(
          runId,
          citation.chunkId ?? null,
          citation.documentId,
          citation.startOffset ?? null,
          citation.endOffset ?? null,
          citation.offsetScope ?? null,
          citation.page ?? null,
          citation.paragraph ?? null,
          citation.quote ?? null,
          now,
        )
      }
    })
    tx(citations)
  }
}
