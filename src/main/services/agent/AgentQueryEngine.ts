import path from 'node:path'
import type { App } from 'electron'
import type { AssistantMessage as PiAssistantMessage, Message, UserMessage as PiUserMessage } from '@earendil-works/pi-ai'
import type { AgentStreamEventKind, AgentStreamEventPayloadMap } from '@/shared/ipc'
import { asRecord, stringifyFull, stringifyPreview, truncateText } from '@/shared/textPreview'
import { getDatabase } from '../database'
import { getLogger } from '../logging/LoggerService'
import { loadAgentWorkspaceSettings } from '../preferences/PreferenceService'
import type { HybridSearchService } from '../retrieval/HybridSearchService'
import { resolveModelConfig } from './PiModelResolver'
import { createReasoningStreamOptions } from './reasoning'
import { buildAgentTools } from './tools'
import {
  createDoiyQueryRuntime,
  DoiyAgentRuntime,
  type DoiyActivatedSkillContext,
  type DoiyAgentContext,
  type DoiyAgentEvent,
  type DoiyAgentState,
  type DoiyApprovalRequest,
  type DoiyToolCall,
  type DoiyToolResult,
} from './runtime'
import type { AgentCitation, AgentQueryRequest, AgentQueryResult } from './types'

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
  onRuntimeEvent?: (event: DoiyAgentEvent) => void
  onApprovalRequired?: (
    request: DoiyApprovalRequest,
    state: DoiyAgentState,
  ) => Promise<{ approved: boolean; reason?: string } | { paused: true }>
  approvalResume?: {
    state: DoiyAgentState
    decision: { approved: boolean; reason?: string }
  }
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

export class AgentApprovalPausedError extends Error {
  readonly code = 'AGENT_APPROVAL_PAUSED'

  constructor(
    readonly approval: DoiyApprovalRequest,
    readonly state: DoiyAgentState,
  ) {
    super('Agent runtime paused for tool approval.')
    this.name = 'AgentApprovalPausedError'
  }
}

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

function isDoiyToolCall(value: unknown): value is DoiyToolCall {
  const record = asRecord(value)
  return Boolean(record && typeof record.id === 'string' && typeof record.name === 'string')
}

function isDoiyToolResult(value: unknown): value is DoiyToolResult {
  const record = asRecord(value)
  return Boolean(
    record
      && typeof record.toolCallId === 'string'
      && typeof record.toolName === 'string'
      && typeof record.ok === 'boolean',
  )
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
      const approvedToolCallIds = new Set<string>()
      const hasWriteTools = toolNames.some((n) => n === 'note_write' || n === 'shell' || n === 'knowledge_create')
      const baseSystemPrompt = options?.systemPrompt ?? [
        '你是 Doiy Agent。若知识库引用存在，必须优先基于引用内容回答。',
        '回答中不要编造未命中的事实；依据不足时明确说明未找到足够依据。',
        `你有以下工具可用：${toolNames.join('、')}。根据任务需要合理使用工具。`,
        hasWriteTools
          ? '你可以使用写入工具来创建笔记、文档或执行命令，但请谨慎操作，执行前确认用户意图。'
          : '当需要读取本地文件时，可以调用只读工具，但绝不能提出写操作。',
        'Skill 链路规则：Skill 是本地文件夹。若用户选择或点名某个 Skill，先阅读该 Skill 的 SKILL.md；需要额外上下文时用 glob/read 读取它列出的支持文件。',
        '生成 PDF、HTML、图片、表格或其他文件产物时，必须通过 shell 在工作区或 .doiy/runtime/artifacts/skills 下创建真实文件；不要用 note_write 或 knowledge_create 保存中间 HTML、临时文件或最终产物。note_write 只用于用户明确要求创建/更新笔记。',
        '运行 Skill 附带脚本时使用 shell，并优先按 SKILL.md、README、package manifest 或脚本 --help 中的说明执行。若脚本需要 Python 共享沙箱依赖，可在 shell 中使用 envProfile="python-sandbox"。命令报错时根据 stderr/stdout 调整路径、参数或依赖安装步骤继续推进。',
        'shell 命令可能 30 秒软超时并返回 processId；这表示进程仍在运行。先用 shell action="observe" 查看 stdout/stderr 和完成状态，再决定继续等待、终止或调整命令，避免重复启动同一长任务。',
        '回答尽量简洁，中文输出。',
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

      const piMessages: Message[] = []
      let syntheticTimestamp = Date.now()
      for (const message of messages) {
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
      let fullThinking = ''
      let finalText = ''
      const toolTimestamps = new Map<string, number>()
      const toolInputPreviews = new Map<string, string>()
      const emittedToolStarts = new Set<string>()
      let hasToolEvent = false

      const emitRuntimeEvent = (event: DoiyAgentEvent): void => {
        options?.onRuntimeEvent?.(event)
        switch (event.type) {
          case 'llm_delta': {
            const payload = asRecord(event.payload)
            const delta = typeof payload?.delta === 'string' ? payload.delta : ''
            if (!delta) return
            fullText += delta
            options?.onEvent?.({ kind: 'agent.query.delta', payload: { delta, fullText, partType: 'text' } })
            break
          }
          case 'llm_thinking_delta': {
            const payload = asRecord(event.payload)
            const delta = typeof payload?.delta === 'string' ? payload.delta : ''
            if (!delta) return
            fullThinking = typeof payload?.fullText === 'string' ? payload.fullText : `${fullThinking}${delta}`
            options?.onEvent?.({
              kind: 'agent.query.delta',
              payload: { delta, fullText: fullThinking, partType: 'thinking' },
            })
            break
          }
          case 'tool_call_detected': {
            const payload = asRecord(event.payload)
            const toolCallId = typeof payload?.toolCallId === 'string' ? payload.toolCallId : undefined
            const toolName = typeof payload?.toolName === 'string' ? payload.toolName : undefined
            if (!toolCallId || !toolName) return
            hasToolEvent = true
            const inputPreview = stringifyPreview(payload?.arguments ?? {})
            toolInputPreviews.set(toolCallId, inputPreview)
            const isFirstUpdate = !toolTimestamps.has(toolCallId)
            if (isFirstUpdate) toolTimestamps.set(toolCallId, event.timestamp)
            if (!isFirstUpdate) return
            emittedToolStarts.add(toolCallId)
            options?.onEvent?.({
              kind: 'agent.query.tool.start',
              payload: {
                inputPreview,
                startedAt: toolTimestamps.get(toolCallId),
                state: 'input-available',
                toolCallId,
                toolName,
              },
            })
            break
          }
          case 'tool_call_delta': {
            const payload = asRecord(event.payload)
            const toolCallId = typeof payload?.toolCallId === 'string' ? payload.toolCallId : undefined
            const toolName = typeof payload?.toolName === 'string' ? payload.toolName : undefined
            const delta = typeof payload?.delta === 'string' ? payload.delta : ''
            if (!toolCallId || !toolName || !delta) return
            hasToolEvent = true
            const inputPreview = stringifyPreview(payload?.arguments ?? {})
            toolInputPreviews.set(toolCallId, inputPreview)
            if (!toolTimestamps.has(toolCallId)) toolTimestamps.set(toolCallId, event.timestamp)
            options?.onEvent?.({
              kind: 'agent.query.tool.delta',
              payload: {
                delta,
                inputPreview,
                startedAt: toolTimestamps.get(toolCallId),
                state: 'input-streaming',
                toolCallId,
                toolName,
              },
            })
            break
          }
          case 'llm_completed': {
            const payload = asRecord(event.payload)
            finalText = typeof payload?.content === 'string' ? payload.content.trim() : ''
            break
          }
          case 'tool_call_started': {
            if (!isDoiyToolCall(event.payload)) return
            hasToolEvent = true
            const inputPreview = stringifyPreview(event.payload.arguments)
            toolInputPreviews.set(event.payload.id, inputPreview)
            if (!emittedToolStarts.has(event.payload.id)) {
              if (!toolTimestamps.has(event.payload.id)) {
                toolTimestamps.set(event.payload.id, event.timestamp)
              }
              emittedToolStarts.add(event.payload.id)
              options?.onEvent?.({
                kind: 'agent.query.tool.start',
                payload: {
                  inputPreview,
                  startedAt: toolTimestamps.get(event.payload.id) ?? event.timestamp,
                  state: 'input-available',
                  toolCallId: event.payload.id,
                  toolName: event.payload.name,
                },
              })
            }
            this.logger.debug({
              runId,
              argsPreview: inputPreview,
              toolCallId: event.payload.id,
              toolName: event.payload.name,
            }, 'before tool call')
            break
          }
          case 'tool_call_completed': {
            if (!isDoiyToolResult(event.payload)) return
            hasToolEvent = true
            const startedAt = toolTimestamps.get(event.payload.toolCallId)
            const inputPreview = toolInputPreviews.get(event.payload.toolCallId) ?? ''
            const finishedAt = event.timestamp
            if (!event.payload.ok) {
              options?.onEvent?.({
                kind: 'agent.query.tool.error',
                payload: {
                  error: event.payload.error ?? { code: 'AGENT_TOOL_FAILED', message: 'Tool execution failed' },
                  finishedAt,
                  inputPreview,
                  startedAt,
                  state: 'error',
                  toolCallId: event.payload.toolCallId,
                  toolName: event.payload.toolName,
                },
              })
            } else {
              const result = event.payload.result
              const outputPreview = asRecord(result)?.content && Array.isArray(asRecord(result)?.content)
                ? (asRecord(result)?.content as unknown[])
                    .filter((part): part is { type: 'text'; text: string } =>
                      Boolean(asRecord(part) && asRecord(part)?.type === 'text' && typeof asRecord(part)?.text === 'string'),
                    )
                    .map((part) => part.text)
                    .join('\n')
                : stringifyPreview(result)
              options?.onEvent?.({
                kind: 'agent.query.tool.complete',
                payload: {
                  finishedAt,
                  inputPreview,
                  outputPreview: stringifyPreview(outputPreview),
                  result,
                  startedAt,
                  state: 'result',
                  toolCallId: event.payload.toolCallId,
                  toolName: event.payload.toolName,
                },
              })
            }
            break
          }
          case 'approval_requested': {
            const payload = asRecord(event.payload)
            const toolCall = isDoiyToolCall(payload?.toolCall) ? payload.toolCall : null
            hasToolEvent = true
            if (toolCall && !toolTimestamps.has(toolCall.id)) toolTimestamps.set(toolCall.id, event.timestamp)
            break
          }
          case 'plan_created': {
            const toolCallId = `plan-${event.operationId}`
            hasToolEvent = true
            options?.onEvent?.({
              kind: 'agent.query.tool.complete',
              payload: {
                finishedAt: event.timestamp,
                inputPreview: '',
                outputPreview: stringifyFull(event.payload),
                result: event.payload,
                startedAt: event.timestamp,
                state: 'result',
                toolCallId,
                toolName: 'doiy_plan',
              },
            })
            break
          }
          case 'plan_step_updated': {
            const payload = asRecord(event.payload)
            const toolCallId = `plan-step-${event.operationId}-${String(payload?.stepId ?? event.timestamp)}`
            hasToolEvent = true
            options?.onEvent?.({
              kind: 'agent.query.tool.complete',
              payload: {
                finishedAt: event.timestamp,
                inputPreview: stringifyPreview(payload ?? {}),
                outputPreview: stringifyFull(payload ?? {}),
                result: payload,
                startedAt: event.timestamp,
                state: 'result',
                toolCallId,
                toolName: 'doiy_plan_update',
              },
            })
            break
          }
          default:
            break
        }
      }

      const { initialState, runtime } = createDoiyQueryRuntime({
        abortSignal: options?.abortSignal,
        apiKey,
        getSearchService: () => searchService,
        maxSteps: 20,
        messages: piMessages,
        metadata: {
          ...(options?.initialActivatedSkills?.length
            ? { activatedSkills: options.initialActivatedSkills }
            : {}),
          mode: request.mode ?? 'global',
          requestedModel: options?.modelId,
          runId,
        },
        model,
        onEvent: emitRuntimeEvent,
        operationId: runId,
        roots,
        streamOptions: createReasoningStreamOptions(model, options?.thinkingEnabled),
        systemPrompt,
        tools: agentTools,
        allowedWriteTools: options?.allowedWriteTools,
        enableWriteTools: options?.enableWriteTools,
      })

      let state: DoiyAgentState = initialState
      let context: DoiyAgentContext | undefined
      let runtimeResult
      if (options?.approvalResume) {
        const approval = options.approvalResume.state.pendingApproval
        if (options.approvalResume.decision.approved && approval?.toolCall) {
          approvedToolCallIds.add(approval.toolCall.id)
        }
        const resumed = DoiyAgentRuntime.createApprovalResume({
          approved: options.approvalResume.decision.approved,
          reason: options.approvalResume.decision.reason,
          state: options.approvalResume.state,
        })
        state = resumed.state
        context = resumed.context
        runtimeResult = await runtime.run(state, context)
      } else {
        runtimeResult = await runtime.run(state, context)
      }

      while (runtimeResult.state.status === 'waiting_for_approval') {
        const approval = runtimeResult.state.pendingApproval
        if (!approval) {
          throw new Error('AGENT_REQUIRES_APPROVAL: Approval state is missing pending approval details.')
        }
        if (!options?.onApprovalRequired) {
          throw new Error('AGENT_REQUIRES_APPROVAL: This query requested a tool that requires user approval.')
        }

        const decision = await options.onApprovalRequired(approval, runtimeResult.state)
        if (!('approved' in decision)) {
          throw new AgentApprovalPausedError(approval, runtimeResult.state)
        }
        if (!decision.approved) {
          finalText = decision.reason?.trim() || '已拒绝执行需要授权的工具调用。'
        } else if (approval.toolCall) {
          approvedToolCallIds.add(approval.toolCall.id)
        }
        const resumed = DoiyAgentRuntime.createApprovalResume({
          approved: decision.approved,
          reason: decision.reason,
          state: runtimeResult.state,
        })
        state = resumed.state
        context = resumed.context
        runtimeResult = await runtime.run(state, context)
      }

      if (runtimeResult.state.status === 'error') {
        const code = runtimeResult.state.error?.code ?? 'DOIY_AGENT_RUNTIME_ERROR'
        const message = runtimeResult.state.error?.message ?? 'Agent runtime failed.'
        throw new Error(`${code}: ${message}`)
      }

      if (runtimeResult.state.status === 'waiting_for_clarification') {
        throw new Error('AGENT_REQUIRES_CLARIFICATION: This query requires an additional user answer.')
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
