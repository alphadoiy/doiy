import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import type { App } from 'electron'
import type { AssistantMessage as PiAssistantMessage, Message, UserMessage as PiUserMessage } from '@mariozechner/pi-ai'
import { Agent } from '@mariozechner/pi-agent-core'
import type { AgentEvent, AgentMessage } from '@mariozechner/pi-agent-core'
import { lexicalJsonToMarkdown } from '@/shared/editor/config'
import type { AgentStreamEventKind, AgentStreamEventPayloadMap } from '@/shared/ipc'
import { getAllDocuments, getDocumentById, getDocumentFilePath, readDocumentContent } from '../knowledge'
import { getDatabase } from '../database'
import { loadAgentWorkspaceSettings } from '../preferences/PreferenceService'
import { resolveModelConfig } from './PiModelResolver'
import { buildAgentTools } from './tools'
import type { AgentCitation, AgentQueryRequest, AgentQueryResult } from './types'

type QueryChunk = {
  documentId: string
  documentName: string
  quote: string
  score: number
  page?: number
  paragraph?: number
}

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

const MAX_GLOBAL_DOCS = 50
const MAX_PDF_PAGES = 3
const MAX_CITATIONS = 5
const MAX_AGENT_LOG_CHARS = 4000
const MAX_TOOL_PREVIEW_CHARS = 1600

function normalizeText(text: string): string {
  return text.replace(/\s+/g, ' ').trim()
}

function tokenize(input: string): string[] {
  return normalizeText(input)
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((token) => token.length >= 2)
}

function scoreChunk(questionTokens: string[], text: string): number {
  if (!questionTokens.length) return 0
  const lower = text.toLowerCase()
  let score = 0
  for (const token of questionTokens) {
    if (lower.includes(token)) score += 1
  }
  return score
}

function toAgentCitation(chunk: QueryChunk): AgentCitation {
  return {
    documentId: chunk.documentId,
    documentName: chunk.documentName,
    page: chunk.page,
    paragraph: chunk.paragraph,
    quote: chunk.quote,
  }
}

function buildFallbackAnswer(question: string, chunks: QueryChunk[]): string {
  if (chunks.length === 0) {
    return `未在当前范围检索到与问题「${question}」高度相关的内容。请缩小问题范围或指定上下文文档。`
  }

  const summary = chunks.slice(0, 3).map((chunk, index) => {
    const anchor = chunk.page
      ? `第 ${chunk.page} 页`
      : chunk.paragraph
        ? `第 ${chunk.paragraph} 段`
        : '文档片段'
    return `${index + 1}. ${chunk.documentName}（${anchor}）：${chunk.quote}`
  })

  return `基于当前知识库检索到以下相关内容：\n${summary.join('\n')}`
}

function splitParagraphChunks(documentId: string, documentName: string, text: string): QueryChunk[] {
  const paragraphs = text
    .split(/\n\s*\n/g)
    .map((paragraph) => normalizeText(paragraph))
    .filter(Boolean)

  return paragraphs.map((paragraph, index) => ({
    documentId,
    documentName,
    quote: paragraph.slice(0, 300),
    paragraph: index + 1,
    score: 0,
  }))
}

function clipForLog(value: string): string {
  if (value.length <= MAX_AGENT_LOG_CHARS) return value
  return `${value.slice(0, MAX_AGENT_LOG_CHARS)}…`
}

type ModelMessageInput = { role: 'system' | 'user' | 'assistant'; content: string }

function normalizeModelMessages(messages: ModelMessageInput[]): ModelMessageInput[] {
  const normalized: ModelMessageInput[] = []
  for (const message of messages) {
    const content = message.content.trim()
    if (!content) continue
    const last = normalized[normalized.length - 1]
    if (last && last.role === message.role && last.content === content) {
      continue
    }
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
  const roots = [baseCwd, ...additionalWorkingDirectories]
    .map((item) => path.resolve(item))
    .filter((item, index, arr) => arr.indexOf(item) === index)
  return roots
}

async function readPdfTextChunks(documentId: string, documentName: string): Promise<QueryChunk[]> {
  const doc = getDocumentById(documentId)
  if (!doc) return []

  const sourcePath = getDocumentFilePath(doc)
  const pdfjsLib = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const data = new Uint8Array(fs.readFileSync(sourcePath))

  const standardFontsDir = path.join(process.cwd(), 'node_modules/pdfjs-dist/standard_fonts')
  const standardFontDataUrl = fs.existsSync(standardFontsDir)
    ? `${pathToFileURL(standardFontsDir).href}/`
    : undefined

  const loadingTask = pdfjsLib.getDocument({
    data,
    useSystemFonts: true,
    ...(standardFontDataUrl ? { standardFontDataUrl } : {}),
  })

  const pdfDoc = await loadingTask.promise
  const totalPages = Math.min(pdfDoc.numPages, MAX_PDF_PAGES)
  const chunks: QueryChunk[] = []

  for (let pageNumber = 1; pageNumber <= totalPages; pageNumber += 1) {
    const page = await pdfDoc.getPage(pageNumber)
    const textContent = await page.getTextContent()
    const text = normalizeText(
      textContent.items
        .map((item) => {
          if ('str' in item) {
            return String(item.str)
          }
          return ''
        })
        .join(' '),
    )

    if (!text) continue

    chunks.push({
      documentId,
      documentName,
      quote: text.slice(0, 300),
      page: pageNumber,
      score: 0,
    })
  }

  await pdfDoc.destroy()
  return chunks
}

// ── AgentQueryEngine ──────────────────────────────────────────────────────

export class AgentQueryEngine {
  constructor(private readonly app: App) {}

  async execute(request: AgentQueryRequest, runId: string, options?: ExecuteOptions): Promise<AgentQueryResult> {
    const question = request.question.trim()
    if (!question) {
      throw new Error('Question is required.')
    }
    try {
      const skipKnowledgeRetrieval = options?.skipKnowledgeRetrieval === true
      const docs = skipKnowledgeRetrieval ? [] : this.pickCandidateDocuments(request)
      const questionTokens = skipKnowledgeRetrieval ? [] : tokenize(question)
      const chunks = skipKnowledgeRetrieval ? [] : await this.collectChunks(docs)

      for (const chunk of chunks) {
        chunk.score = scoreChunk(questionTokens, chunk.quote)
      }

      const ranked = chunks
        .filter((chunk) => chunk.score > 0)
        .sort((a, b) => b.score - a.score)
        .slice(0, MAX_CITATIONS)

      const citations = ranked.map(toAgentCitation)
      options?.onEvent?.({
        kind: 'agent.query.meta',
        payload: { citations },
      })

      const knowledgeContext = ranked
        .slice(0, 3)
        .map((chunk) => `- ${chunk.documentName}: ${chunk.quote}`)
        .join('\n')

      const workspace = loadAgentWorkspaceSettings(this.app)
      const baseCwd = process.cwd()
      const roots = flattenWorkspaceRoots(baseCwd, workspace.additionalWorkingDirectories)
      const agentTools = buildAgentTools(roots)

      const systemPrompt = options?.systemPrompt ?? [
        '你是 Doiy Agent。你必须优先根据知识库上下文回答问题。',
        '当需要读取本地文件时，可以调用只读工具，但绝不能提出写操作。',
        '回答尽量简洁，中文输出。',
      ].join('\n')

      // Build model input messages
      const modelMessages: ModelMessageInput[] =
        options?.modelMessages?.length
          ? options.modelMessages
          : [
              {
                role: 'user' as const,
                content: `问题：${question}\n\n知识库候选片段：\n${knowledgeContext || '（暂无命中片段）'}`,
              },
            ]
      const messages = normalizeModelMessages(modelMessages)

      console.info('[agent.query.start]', {
        runId,
        mode: request.mode ?? 'global',
        contextDocumentIds: request.contextDocumentIds ?? [],
        candidateDocumentCount: docs.length,
        citationCount: citations.length,
      })

      const { model, apiKey } = resolveModelConfig(this.app, options?.modelId)
      console.info('[agent.model.request]', {
        runId,
        model: model.id,
        requestedModel: options?.modelId,
        toolNames: agentTools.map((t) => t.name),
        roots,
        system: clipForLog(systemPrompt),
        messages: messages.map((message) => ({
          role: message.role,
          content: clipForLog(message.content),
        })),
      })

      console.info('[agent.model.config]', {
        runId,
        provider: model.provider,
        api: model.api,
        modelId: model.id,
        hasApiKey: Boolean(apiKey),
        baseUrl: 'baseUrl' in model ? (model as { baseUrl?: string }).baseUrl : undefined,
      })

      const piMessages: Message[] = []
      let syntheticTimestamp = Date.now()
      for (const message of messages) {
        if (message.role === 'system') continue
        if (message.role === 'user') {
          piMessages.push({
            role: 'user',
            content: message.content,
            timestamp: syntheticTimestamp++,
          } satisfies PiUserMessage)
        } else if (message.role === 'assistant') {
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
              cost: {
                input: 0,
                output: 0,
                cacheRead: 0,
                cacheWrite: 0,
                total: 0,
              },
            },
            stopReason: 'stop',
            timestamp: syntheticTimestamp++,
          } satisfies PiAssistantMessage)
        }
      }

      const agent = new Agent({
        initialState: {
          systemPrompt,
          model,
          tools: agentTools,
          messages: piMessages,
        },
        convertToLlm: (agentMessages: AgentMessage[]): Message[] => {
          return agentMessages.filter((message): message is Message =>
            typeof message === 'object'
            && message !== null
            && 'role' in message
            && (
              message.role === 'user'
              || message.role === 'assistant'
              || message.role === 'toolResult'
            ),
          )
        },
        getApiKey: async () => apiKey,
        toolExecution: 'parallel',
        beforeToolCall: async ({ toolCall, args }) => {
          console.info('[pi-agent.beforeToolCall]', {
            toolCallId: toolCall.id,
            toolName: toolCall.name,
            argsPreview: stringifyPreview(args),
          })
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
              options?.onEvent?.({
                kind: 'agent.query.delta',
                payload: {
                  delta: aEvent.delta,
                  fullText,
                },
              })
            } else if (aEvent.type === 'toolcall_start') {
              hasToolEvent = true
              const partialCall = aEvent.partial.content[aEvent.contentIndex]
              const toolName = partialCall?.type === 'toolCall' ? partialCall.name : 'unknown'
              const toolCallId = partialCall?.type === 'toolCall' ? partialCall.id : `idx-${aEvent.contentIndex}`
              toolTimestamps.set(toolCallId, Date.now())
              options?.onEvent?.({
                kind: 'agent.query.tool.start',
                payload: {
                  toolCallId,
                  toolName,
                  state: 'input-streaming',
                  inputPreview: '',
                  startedAt: Date.now(),
                },
              })
            } else if (aEvent.type === 'toolcall_delta') {
              hasToolEvent = true
              const partialCall = aEvent.partial.content[aEvent.contentIndex]
              const toolName = partialCall?.type === 'toolCall' ? partialCall.name : 'unknown'
              const toolCallId = partialCall?.type === 'toolCall' ? partialCall.id : `idx-${aEvent.contentIndex}`
              const argsPreview = partialCall?.type === 'toolCall'
                ? stringifyPreview(partialCall.arguments ?? {})
                : ''
              options?.onEvent?.({
                kind: 'agent.query.tool.delta',
                payload: {
                  toolCallId,
                  toolName,
                  state: 'input-streaming',
                  delta: aEvent.delta,
                  inputPreview: argsPreview,
                  startedAt: toolTimestamps.get(toolCallId),
                },
              })
            } else if (aEvent.type === 'toolcall_end') {
              hasToolEvent = true
              const call = aEvent.toolCall
              options?.onEvent?.({
                kind: 'agent.query.tool.start',
                payload: {
                  toolCallId: call.id,
                  toolName: call.name,
                  state: 'input-available',
                  inputPreview: stringifyPreview(call.arguments),
                  startedAt: toolTimestamps.get(call.id),
                },
              })
            }
            break
          }
          case 'tool_execution_end': {
            hasToolEvent = true
            const startedAt = toolTimestamps.get(event.toolCallId)
            const finishedAt = Date.now()

            if (event.isError) {
              const errorMessage = event.result?.content?.[0]?.type === 'text'
                ? event.result.content[0].text
                : 'Tool execution failed'
              options?.onEvent?.({
                kind: 'agent.query.tool.error',
                payload: {
                  toolCallId: event.toolCallId,
                  toolName: event.toolName,
                  state: 'error',
                  inputPreview: '',
                  startedAt,
                  finishedAt,
                  error: {
                    code: 'AGENT_TOOL_FAILED',
                    message: errorMessage,
                  },
                },
              })
            } else {
              const outputPreview = event.result?.content?.[0]?.type === 'text'
                ? limitPreview(event.result.content[0].text)
                : ''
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
          case 'agent_start':
          case 'agent_end':
          case 'turn_start':
          case 'message_start':
          case 'tool_execution_start':
          case 'tool_execution_update':
            break
          case 'message_end':
            modelErrorMessage = extractAssistantErrorMessage(event.message) ?? modelErrorMessage
            break
          case 'turn_end':
            modelErrorMessage = extractAssistantErrorMessage(event.message) ?? modelErrorMessage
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
        if (abortHandler) {
          options?.abortSignal?.removeEventListener('abort', abortHandler)
        }
      }

      if (modelErrorMessage) {
        throw new Error(`MODEL_API_ERROR: ${modelErrorMessage}`)
      }

      const trimmedText = fullText.trim()
      if (options?.skipKnowledgeRetrieval && !trimmedText && !hasToolEvent) {
        throw new Error('MODEL_EMPTY_RESPONSE: No text delta or tool events were emitted.')
      }
      const answer = trimmedText || (
        options?.skipKnowledgeRetrieval
          ? ''
          : buildFallbackAnswer(question, ranked)
      )
      this.persistCitations(runId, citations)
      console.info('[agent.query.complete]', {
        runId,
        answerLength: answer.length,
        citationCount: citations.length,
      })

      return {
        answer,
        citations,
        runId,
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      console.error('[agent.query.failed]', {
        runId,
        message,
      })
      throw error
    }
  }

  private pickCandidateDocuments(request: AgentQueryRequest) {
    if (request.mode === 'focused' && request.contextDocumentIds?.length) {
      return request.contextDocumentIds
        .map((id) => getDocumentById(id))
        .filter((doc): doc is NonNullable<ReturnType<typeof getDocumentById>> => !!doc)
    }

    if (request.contextDocumentIds?.length) {
      const scoped = request.contextDocumentIds
        .map((id) => getDocumentById(id))
        .filter((doc): doc is NonNullable<ReturnType<typeof getDocumentById>> => !!doc)
      if (scoped.length > 0) return scoped
    }

    return getAllDocuments().slice(0, MAX_GLOBAL_DOCS)
  }

  private async collectChunks(
    docs: ReturnType<AgentQueryEngine['pickCandidateDocuments']>,
  ): Promise<QueryChunk[]> {
    const chunks: QueryChunk[] = []

    for (const doc of docs) {
      if (doc.fileType === 'pdf') {
        const pdfChunks = await readPdfTextChunks(doc.id, doc.originalName)
        chunks.push(...pdfChunks)
        continue
      }

      const contentResult = readDocumentContent(doc.id)
      if (typeof contentResult.content !== 'string') continue

      const rawText = doc.fileType === 'note'
        ? lexicalJsonToMarkdown(contentResult.content)
        : contentResult.content

      chunks.push(...splitParagraphChunks(doc.id, doc.originalName, rawText))
    }

    return chunks
  }

  private persistCitations(runId: string, citations: AgentCitation[]): void {
    if (citations.length === 0) return

    const db = getDatabase()
    const now = Date.now()
    const insert = db.prepare(`
      INSERT INTO citations (id, answer_run_id, document_id, page, paragraph, quote, created_at)
      VALUES (lower(hex(randomblob(16))), ?, ?, ?, ?, ?, ?)
    `)

    const tx = db.transaction((items: AgentCitation[]) => {
      for (const citation of items) {
        insert.run(
          runId,
          citation.documentId,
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
