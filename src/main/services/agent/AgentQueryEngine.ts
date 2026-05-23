import path from 'node:path'
import type { App } from 'electron'
import type { AssistantMessage as PiAssistantMessage, Message, UserMessage as PiUserMessage } from '@mariozechner/pi-ai'
import type { AgentStreamEventKind, AgentStreamEventPayloadMap } from '@/shared/ipc'
import { getDatabase } from '../database'
import { getLogger } from '../logging/LoggerService'
import { loadAgentWorkspaceSettings } from '../preferences/PreferenceService'
import type { HybridSearchService } from '../retrieval/HybridSearchService'
import { resolveModelConfig } from './PiModelResolver'
import { buildAgentTools, createDefaultToolRegistry } from './tools'
import {
  createDoiyQueryRuntime,
  DoiyAgentRuntime,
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
const MAX_TOOL_PREVIEW_CHARS = 1600

type AgentQueryStreamEvent = {
  [K in AgentStreamEventKind]: {
    kind: K
    payload: AgentStreamEventPayloadMap[K]
  }
}[AgentStreamEventKind]

type ExecuteOptions = {
  abortSignal?: AbortSignal
  onEvent?: (event: AgentQueryStreamEvent) => void
  onApprovalRequired?: (request: DoiyApprovalRequest) => Promise<{ approved: boolean; reason?: string }>
  enableWriteTools?: boolean
  skipKnowledgeRetrieval?: boolean
  systemPrompt?: string
  modelId?: string
  modelMessages?: Array<{
    role: 'system' | 'user' | 'assistant'
    content: string
  }>
}

type ModelMessageInput = { role: 'system' | 'user' | 'assistant'; content: string }

function buildNoEvidenceAnswer(question: string): string {
  return `当前索引范围未找到足够依据来回答「${question}」。请缩小范围、补充文档，或等待索引完成后再试。`
}

function clipForLog(value: string): string {
  if (value.length <= MAX_AGENT_LOG_CHARS) return value
  return `${value.slice(0, MAX_AGENT_LOG_CHARS)}…`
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

function limitPreview(value: string): string {
  if (value.length <= MAX_TOOL_PREVIEW_CHARS) return value
  return `${value.slice(0, MAX_TOOL_PREVIEW_CHARS)}…`
}

const TOOL_PREVIEW_FIELDS: Record<string, readonly string[]> = {
  knowledge_create: ['folderId', 'fileName', 'approvalToken'],
  note_write: ['noteId', 'title', 'approvalToken'],
}

function omitLargeToolFields(toolName: string, value: unknown): unknown {
  const fields = TOOL_PREVIEW_FIELDS[toolName]
  if (!fields) return value
  if (!value || typeof value !== 'object' || Array.isArray(value)) return value

  const record = value as Record<string, unknown>
  const preview: Record<string, unknown> = {}
  for (const key of fields) {
    if (record[key] !== undefined) preview[key] = record[key]
  }
  if (typeof record.content === 'string') preview.contentLength = record.content.length
  return preview
}

function stringifyPreview(value: unknown): string {
  if (typeof value === 'string') return limitPreview(value)
  try {
    const serialized = JSON.stringify(value, null, 2)
    return limitPreview(serialized ?? String(value))
  } catch {
    return '[unserializable result]'
  }
}

function stringifyFull(value: unknown): string {
  if (typeof value === 'string') return value
  try {
    const serialized = JSON.stringify(value, null, 2)
    return serialized ?? String(value)
  } catch {
    return '[unserializable result]'
  }
}

function flattenWorkspaceRoots(baseCwd: string, additionalWorkingDirectories: string[]): string[] {
  return [baseCwd, ...additionalWorkingDirectories]
    .map((item) => path.resolve(item))
    .filter((item, index, arr) => arr.indexOf(item) === index)
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' ? value as Record<string, unknown> : null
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
        enableWriteTools: options?.enableWriteTools,
        getSearchService: () => searchService,
      })
      const toolRegistry = createDefaultToolRegistry()
      const toolNames = agentTools.map((t) => t.name)
      const approvedToolCallIds = new Set<string>()
      const requiresApproval = (toolName: string): boolean => {
        const manifest = toolRegistry.get(toolName)
        return Boolean(manifest && manifest.humanIntervention !== 'never')
      }
      const hasWriteTools = toolNames.some((n) => n === 'note_write' || n === 'shell' || n === 'knowledge_create')
      const systemPrompt = options?.systemPrompt ?? [
        '你是 Doiy Agent。若知识库引用存在，必须优先基于引用内容回答。',
        '回答中不要编造未命中的事实；依据不足时明确说明未找到足够依据。',
        `你有以下工具可用：${toolNames.join('、')}。根据任务需要合理使用工具。`,
        hasWriteTools
          ? [
              '你可以使用写入工具来创建笔记、文档或执行命令，但请谨慎操作，执行前确认用户意图。',
              '写入笔记或知识库文档必须分两步：第一步调用 note_write_prepare 或 knowledge_create_prepare，只提交写入/创建意图、目标标题或文件名、内容范围摘要，不要生成完整正文；用户确认后 prepare 会返回 approvalToken。',
              '第二步再生成正文并调用 note_write 或 knowledge_create，必须使用 prepare 返回的 approvalToken，并保持目标字段与已确认内容一致。不要跳过 prepare。',
            ].join('\n')
          : '当需要读取本地文件时，可以调用只读工具，但绝不能提出写操作。',
        '回答尽量简洁，中文输出。',
      ].join('\n')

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
      let finalText = ''
      const toolTimestamps = new Map<string, number>()
      const toolInputPreviews = new Map<string, string>()
      const emittedToolStarts = new Set<string>()
      let hasToolEvent = false

      const emitRuntimeEvent = (event: DoiyAgentEvent): void => {
        switch (event.type) {
          case 'llm_delta': {
            const payload = asRecord(event.payload)
            const delta = typeof payload?.delta === 'string' ? payload.delta : ''
            if (!delta) return
            fullText += delta
            options?.onEvent?.({ kind: 'agent.query.delta', payload: { delta, fullText } })
            break
          }
          case 'tool_call_detected': {
            const payload = asRecord(event.payload)
            const toolCallId = typeof payload?.toolCallId === 'string' ? payload.toolCallId : undefined
            const toolName = typeof payload?.toolName === 'string' ? payload.toolName : undefined
            if (!toolCallId || !toolName) return
            hasToolEvent = true
            const inputPreview = stringifyPreview(omitLargeToolFields(toolName, payload?.arguments ?? {}))
            toolInputPreviews.set(toolCallId, inputPreview)
            const isFirstUpdate = !toolTimestamps.has(toolCallId)
            if (isFirstUpdate) toolTimestamps.set(toolCallId, event.timestamp)
            if (!isFirstUpdate || (requiresApproval(toolName) && !approvedToolCallIds.has(toolCallId))) return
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
            const inputPreview = stringifyPreview(omitLargeToolFields(toolName, payload?.arguments ?? {}))
            toolInputPreviews.set(toolCallId, inputPreview)
            if (!toolTimestamps.has(toolCallId)) toolTimestamps.set(toolCallId, event.timestamp)
            if (requiresApproval(toolName) && !approvedToolCallIds.has(toolCallId)) {
              options?.onEvent?.({
                kind: 'agent.query.tool.delta',
                payload: {
                  delta,
                  inputPreview,
                  startedAt: toolTimestamps.get(toolCallId),
                  state: 'approval-preparing',
                  toolCallId,
                  toolName,
                },
              })
              return
            }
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
            const inputPreview = stringifyPreview(omitLargeToolFields(event.payload.name, event.payload.arguments))
            toolInputPreviews.set(event.payload.id, inputPreview)
            if (requiresApproval(event.payload.name) && !approvedToolCallIds.has(event.payload.id)) {
              if (!toolTimestamps.has(event.payload.id)) {
                toolTimestamps.set(event.payload.id, event.timestamp)
              }
              break
            }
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
                  state: 'execution-started',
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
                  outputPreview: limitPreview(outputPreview),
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
          mode: request.mode ?? 'global',
          requestedModel: options?.modelId,
          runId,
        },
        model,
        onEvent: emitRuntimeEvent,
        operationId: runId,
        roots,
        systemPrompt,
        tools: agentTools,
        enableWriteTools: options?.enableWriteTools,
      })

      let state: DoiyAgentState = initialState
      let context: DoiyAgentContext | undefined
      let runtimeResult = await runtime.run(state, context)

      while (runtimeResult.state.status === 'waiting_for_approval') {
        const approval = runtimeResult.state.pendingApproval
        if (!approval) {
          throw new Error('AGENT_REQUIRES_APPROVAL: Approval state is missing pending approval details.')
        }
        if (!options?.onApprovalRequired) {
          throw new Error('AGENT_REQUIRES_APPROVAL: This query requested a tool that requires user approval.')
        }

        const decision = await options.onApprovalRequired(approval)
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
        throw new Error('MODEL_EMPTY_RESPONSE: No text delta or tool events were emitted.')
      }

      if (!trimmedText) {
        throw new Error('MODEL_EMPTY_RESPONSE: The model finished without a final answer.')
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
