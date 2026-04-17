import path from 'node:path'
import type { App } from 'electron'
import type { AssistantMessage as PiAssistantMessage, Message, UserMessage as PiUserMessage } from '@mariozechner/pi-ai'
import { Agent } from '@mariozechner/pi-agent-core'
import type { AgentEvent, AgentMessage } from '@mariozechner/pi-agent-core'
import type { AgentStreamEventKind, AgentStreamEventPayloadMap } from '@/shared/ipc'
import { getDatabase } from '../database'
import { getLogger } from '../logging/LoggerService'
import { loadAgentWorkspaceSettings } from '../preferences/PreferenceService'
import type { HybridSearchService } from '../retrieval/HybridSearchService'
import { resolveModelConfig } from './PiModelResolver'
import { buildAgentTools } from './tools'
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
  skipKnowledgeRetrieval?: boolean
  systemPrompt?: string
  modelId?: string
  modelMessages?: Array<{
    role: 'system' | 'user' | 'assistant'
    content: string
  }>
}

type ModelMessageInput = { role: 'system' | 'user' | 'assistant'; content: string }

function buildFallbackAnswer(question: string): string {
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

function flattenWorkspaceRoots(baseCwd: string, additionalWorkingDirectories: string[]): string[] {
  return [baseCwd, ...additionalWorkingDirectories]
    .map((item) => path.resolve(item))
    .filter((item, index, arr) => arr.indexOf(item) === index)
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
              fallbackUsed: true,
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
        const answer = buildFallbackAnswer(question)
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
        getSearchService: () => searchService,
      })
      const toolNames = agentTools.map((t) => t.name)
      const hasWriteTools = toolNames.some((n) => n === 'note_write' || n === 'shell' || n === 'knowledge_create')
      const systemPrompt = options?.systemPrompt ?? [
        '你是 Doiy Agent。若知识库引用存在，必须优先基于引用内容回答。',
        '回答中不要编造未命中的事实；依据不足时明确说明未找到足够依据。',
        `你有以下工具可用：${toolNames.join('、')}。根据任务需要合理使用工具。`,
        hasWriteTools
          ? '你可以使用写入工具来创建笔记、文档或执行命令，但请谨慎操作，执行前确认用户意图。'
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

      const agent = new Agent({
        initialState: { systemPrompt, model, tools: agentTools, messages: piMessages },
        convertToLlm: (agentMessages: AgentMessage[]): Message[] => {
          return agentMessages.filter((message): message is Message =>
            typeof message === 'object'
            && message !== null
            && 'role' in message
            && (message.role === 'user' || message.role === 'assistant' || message.role === 'toolResult'),
          )
        },
        getApiKey: async () => apiKey,
        toolExecution: 'parallel',
        beforeToolCall: async ({ toolCall, args }) => {
          this.logger.debug({
            runId,
            toolCallId: toolCall.id,
            toolName: toolCall.name,
            argsPreview: stringifyPreview(args),
          }, 'before tool call')
          return undefined
        },
      })

      let fullText = ''
      const toolTimestamps = new Map<string, number>()
      let hasToolEvent = false
      let modelErrorMessage: string | null = null

      agent.subscribe((event: AgentEvent) => {
        switch (event.type) {
          case 'message_update': {
            const aEvent = event.assistantMessageEvent
            if (aEvent.type === 'text_delta') {
              fullText += aEvent.delta
              options?.onEvent?.({ kind: 'agent.query.delta', payload: { delta: aEvent.delta, fullText } })
            } else if (aEvent.type === 'toolcall_start') {
              hasToolEvent = true
              const partialCall = aEvent.partial.content[aEvent.contentIndex]
              const toolName = partialCall?.type === 'toolCall' ? partialCall.name : 'unknown'
              const toolCallId = partialCall?.type === 'toolCall' ? partialCall.id : `idx-${aEvent.contentIndex}`
              toolTimestamps.set(toolCallId, Date.now())
              options?.onEvent?.({
                kind: 'agent.query.tool.start',
                payload: { toolCallId, toolName, state: 'input-streaming', inputPreview: '', startedAt: Date.now() },
              })
            } else if (aEvent.type === 'toolcall_delta') {
              hasToolEvent = true
              const partialCall = aEvent.partial.content[aEvent.contentIndex]
              const toolName = partialCall?.type === 'toolCall' ? partialCall.name : 'unknown'
              const toolCallId = partialCall?.type === 'toolCall' ? partialCall.id : `idx-${aEvent.contentIndex}`
              const argsPreview = partialCall?.type === 'toolCall' ? stringifyPreview(partialCall.arguments ?? {}) : ''
              options?.onEvent?.({
                kind: 'agent.query.tool.delta',
                payload: { toolCallId, toolName, state: 'input-streaming', delta: aEvent.delta, inputPreview: argsPreview, startedAt: toolTimestamps.get(toolCallId) },
              })
            } else if (aEvent.type === 'toolcall_end') {
              hasToolEvent = true
              const call = aEvent.toolCall
              options?.onEvent?.({
                kind: 'agent.query.tool.start',
                payload: { toolCallId: call.id, toolName: call.name, state: 'input-available', inputPreview: stringifyPreview(call.arguments), startedAt: toolTimestamps.get(call.id) },
              })
            }
            break
          }
          case 'tool_execution_end': {
            hasToolEvent = true
            const startedAt = toolTimestamps.get(event.toolCallId)
            const finishedAt = Date.now()
            if (event.isError) {
              const errorMessage = event.result?.content?.[0]?.type === 'text' ? event.result.content[0].text : 'Tool execution failed'
              options?.onEvent?.({
                kind: 'agent.query.tool.error',
                payload: {
                  toolCallId: event.toolCallId,
                  toolName: event.toolName,
                  state: 'error',
                  inputPreview: '',
                  startedAt,
                  finishedAt,
                  error: { code: 'AGENT_TOOL_FAILED', message: errorMessage },
                },
              })
            } else {
              const outputPreview = event.result?.content?.[0]?.type === 'text' ? limitPreview(event.result.content[0].text) : ''
              options?.onEvent?.({
                kind: 'agent.query.tool.complete',
                payload: {
                  toolCallId: event.toolCallId,
                  toolName: event.toolName,
                  state: 'result',
                  inputPreview: '',
                  outputPreview,
                  result: event.result,
                  startedAt,
                  finishedAt,
                },
              })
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

      let abortHandler: (() => void) | null = null
      if (options?.abortSignal) {
        abortHandler = () => agent.abort()
        options.abortSignal.addEventListener('abort', abortHandler, { once: true })
      }

      try {
        await agent.continue()
        await agent.waitForIdle()
      } finally {
        if (abortHandler) options?.abortSignal?.removeEventListener('abort', abortHandler)
      }

      if (modelErrorMessage) {
        throw new Error(`MODEL_API_ERROR: ${modelErrorMessage}`)
      }

      const trimmedText = fullText.trim()
      if (options?.skipKnowledgeRetrieval && !trimmedText && !hasToolEvent) {
        throw new Error('MODEL_EMPTY_RESPONSE: No text delta or tool events were emitted.')
      }

      const answer = trimmedText || buildFallbackAnswer(question)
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
