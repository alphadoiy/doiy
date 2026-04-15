import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { streamText, tool, jsonSchema } from 'ai'
import { createOpenAI } from '@ai-sdk/openai'
import type { App } from 'electron'
import { lexicalJsonToMarkdown } from '@/shared/editor/config'
import { getAllDocuments, getDocumentById, getDocumentFilePath, readDocumentContent } from '../knowledge'
import { getDatabase } from '../database'
import { loadAgentWorkspaceSettings, loadChatModelSettings, loadProviderSettings, loadProviderToken } from '../preferences/PreferenceService'
import type { AgentCitation, AgentQueryRequest, AgentQueryResult } from './types'

type QueryChunk = {
  documentId: string
  documentName: string
  quote: string
  score: number
  page?: number
  paragraph?: number
}

type AgentQueryStreamEvent =
  | { kind: 'agent.query.delta'; payload: { delta: string; fullText?: string } }
  | { kind: 'agent.query.meta'; payload: { citations: AgentCitation[] } }
  | { kind: 'agent.query.tool.start'; payload: Record<string, unknown> }
  | { kind: 'agent.query.tool.delta'; payload: Record<string, unknown> }
  | { kind: 'agent.query.tool.complete'; payload: Record<string, unknown> }
  | { kind: 'agent.query.tool.error'; payload: Record<string, unknown> }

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

type ToolCallState = {
  toolName: string
  inputPreview: string
  startedAt: number
}

const MAX_GLOBAL_DOCS = 50
const MAX_PDF_PAGES = 3
const MAX_CITATIONS = 5
const MAX_TOOL_PREVIEW_CHARS = 1600
const MAX_TOOL_FILE_BYTES = 1024 * 1024
const MAX_SEARCH_FILES = 4000
const MAX_SEARCH_RESULTS = 200
const MAX_FILE_MATCHES = 20
const MAX_AGENT_LOG_CHARS = 4000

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

function clipForLog(value: string): string {
  if (value.length <= MAX_AGENT_LOG_CHARS) return value
  return `${value.slice(0, MAX_AGENT_LOG_CHARS)}…`
}

function normalizePath(input: string): string {
  const trimmed = input.trim()
  if (!trimmed) throw new Error('Path is required.')
  return path.isAbsolute(trimmed) ? path.normalize(trimmed) : path.normalize(path.resolve(process.cwd(), trimmed))
}

function toReadableFilePath(fullPath: string, roots: string[]): string {
  for (const root of roots) {
    const rel = path.relative(root, fullPath)
    if (!rel.startsWith('..') && !path.isAbsolute(rel)) {
      return rel || '.'
    }
  }
  return fullPath
}

function isPathWithinRoots(fullPath: string, roots: string[]): boolean {
  const normalized = path.resolve(fullPath)
  return roots.some((root) => {
    const rel = path.relative(root, normalized)
    return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))
  })
}

function globPatternToRegExp(pattern: string): RegExp {
  const escaped = pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&')
  const withGlob = escaped
    .replaceAll('\\*\\*', '::DOUBLE_STAR::')
    .replaceAll('\\*', '[^/]*')
    .replaceAll('\\?', '[^/]')
    .replaceAll('::DOUBLE_STAR::', '.*')
  return new RegExp(`^${withGlob}$`)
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

export class AgentQueryEngine {
  constructor(private readonly app: App) {}

  async execute(request: AgentQueryRequest, runId: string, options?: ExecuteOptions): Promise<AgentQueryResult> {
    const question = request.question.trim()
    if (!question) {
      throw new Error('Question is required.')
    }
    try {
      const provider = loadProviderSettings(this.app)
      const token = loadProviderToken(this.app)
      if (!provider.baseUrl) {
        throw new Error('Provider base URL is not configured.')
      }
      if (!token) {
        throw new Error('Provider token is not configured.')
      }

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

      const context = ranked
        .slice(0, 3)
        .map((chunk) => `- ${chunk.documentName}: ${chunk.quote}`)
        .join('\n')

      const toolCalls = new Map<string, ToolCallState>()
      const workspace = loadAgentWorkspaceSettings(this.app)
      const baseCwd = process.cwd()
      const roots = flattenWorkspaceRoots(baseCwd, workspace.additionalWorkingDirectories)
      const openai = createOpenAI({
        baseURL: provider.baseUrl,
        apiKey: token,
      })
      const modelId = options?.modelId?.trim() || loadChatModelSettings(this.app).model || 'gpt-4o-mini'
      const tools = this.buildTools(roots)
      const modelMessages = options?.modelMessages?.length
        ? options.modelMessages
        : [
            {
              role: 'user' as const,
              content: `问题：${question}\n\n知识库候选片段：\n${context || '（暂无命中片段）'}`,
            },
          ]
      const systemPrompt = options?.systemPrompt ?? [
        '你是 Doiy Agent。你必须优先根据知识库上下文回答问题。',
        '当需要读取本地文件时，可以调用只读工具，但绝不能提出写操作。',
        '回答尽量简洁，中文输出。',
      ].join('\n')
      console.info('[agent.query.start]', {
        runId,
        model: modelId,
        mode: request.mode ?? 'global',
        contextDocumentIds: request.contextDocumentIds ?? [],
        candidateDocumentCount: docs.length,
        citationCount: citations.length,
      })

      let fullText = ''
      console.info('[agent.model.request]', {
        runId,
        model: modelId,
        toolNames: Object.keys(tools),
        roots,
        system: clipForLog(systemPrompt),
        messages: modelMessages.map((message) => ({
          role: message.role,
          content: clipForLog(message.content),
        })),
      })
      const result = streamText({
        model: openai(modelId),
        abortSignal: options?.abortSignal,
        system: systemPrompt,
        messages: modelMessages,
        tools,
        maxSteps: 5,
      })

      for await (const part of result.fullStream) {
        if (part.type === 'text-delta' && part.textDelta) {
          fullText += part.textDelta
          options?.onEvent?.({
            kind: 'agent.query.delta',
            payload: {
              delta: part.textDelta,
              fullText,
            },
          })
          continue
        }

        if (part.type === 'tool-call-streaming-start') {
          const startedAt = Date.now()
          const state: ToolCallState = {
            toolName: part.toolName,
            inputPreview: '',
            startedAt,
          }
          toolCalls.set(part.toolCallId, state)
          console.info('[agent.tool.start]', {
            runId,
            toolCallId: part.toolCallId,
            toolName: part.toolName,
            state: 'input-streaming',
          })
          options?.onEvent?.({
            kind: 'agent.query.tool.start',
            payload: {
              toolCallId: part.toolCallId,
              toolName: part.toolName,
              state: 'input-streaming',
              inputPreview: '',
              startedAt,
            },
          })
          continue
        }

        if (part.type === 'tool-call-delta') {
          const existing = toolCalls.get(part.toolCallId)
          const nextPreview = limitPreview(`${existing?.inputPreview ?? ''}${part.argsTextDelta ?? ''}`)
          const startedAt = existing?.startedAt ?? Date.now()
          toolCalls.set(part.toolCallId, {
            toolName: existing?.toolName ?? part.toolName,
            inputPreview: nextPreview,
            startedAt,
          })

          options?.onEvent?.({
            kind: 'agent.query.tool.delta',
            payload: {
              toolCallId: part.toolCallId,
              toolName: part.toolName,
              state: 'input-streaming',
              delta: part.argsTextDelta ?? '',
              inputPreview: nextPreview,
              startedAt,
            },
          })
          continue
        }

        if (part.type === 'tool-call') {
          const inputPreview = stringifyPreview(part.args)
          const startedAt = toolCalls.get(part.toolCallId)?.startedAt ?? Date.now()
          toolCalls.set(part.toolCallId, {
            toolName: part.toolName,
            inputPreview,
            startedAt,
          })
          console.info('[agent.tool.input]', {
            runId,
            toolCallId: part.toolCallId,
            toolName: part.toolName,
            state: 'input-available',
            inputPreview,
          })
          options?.onEvent?.({
            kind: 'agent.query.tool.start',
            payload: {
              toolCallId: part.toolCallId,
              toolName: part.toolName,
              state: 'input-available',
              inputPreview,
              startedAt,
            },
          })
          continue
        }

        if (part.type === 'tool-result') {
          const trace = toolCalls.get(part.toolCallId)
          const finishedAt = Date.now()
          const inputPreview = trace?.inputPreview
          if ('isError' in part && part.isError) {
            console.error('[agent.tool.error]', {
              runId,
              toolCallId: part.toolCallId,
              toolName: part.toolName,
              state: 'error',
              error: stringifyPreview(part.result),
            })
            options?.onEvent?.({
              kind: 'agent.query.tool.error',
              payload: {
                toolCallId: part.toolCallId,
                toolName: part.toolName,
                state: 'error',
                inputPreview,
                startedAt: trace?.startedAt,
                finishedAt,
                error: {
                  code: 'AGENT_TOOL_FAILED',
                  message: stringifyPreview(part.result),
                },
              },
            })
          } else {
            console.info('[agent.tool.result]', {
              runId,
              toolCallId: part.toolCallId,
              toolName: part.toolName,
              state: 'result',
              outputPreview: stringifyPreview(part.result),
            })
            options?.onEvent?.({
              kind: 'agent.query.tool.complete',
              payload: {
                toolCallId: part.toolCallId,
                toolName: part.toolName,
                state: 'result',
                inputPreview,
                outputPreview: stringifyPreview(part.result),
                result: part.result,
                startedAt: trace?.startedAt,
                finishedAt,
              },
            })
          }
          continue
        }

        if (part.type === 'error') {
          throw (part.error instanceof Error ? part.error : new Error('Agent stream part error'))
        }
      }

      const answer = fullText.trim() || (
        options?.skipKnowledgeRetrieval
          ? '未生成回答。'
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

  private buildTools(roots: string[]) {
    const readTool = tool({
      description: 'Read UTF-8 text files in workspace. Supports optional line range.',
      parameters: jsonSchema<{
        path: string
        startLine?: number
        endLine?: number
      }>({
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Absolute or workspace-relative path.' },
          startLine: { type: 'number', minimum: 1 },
          endLine: { type: 'number', minimum: 1 },
        },
        required: ['path'],
        additionalProperties: false,
      }),
      execute: async (args) => {
        const resolved = normalizePath(args.path)
        if (!isPathWithinRoots(resolved, roots)) {
          throw new Error('Path is outside workspace.')
        }
        const stat = fs.statSync(resolved)
        if (!stat.isFile()) {
          throw new Error('Path is not a file.')
        }
        if (stat.size > MAX_TOOL_FILE_BYTES) {
          throw new Error('File is too large for read tool.')
        }
        const content = fs.readFileSync(resolved, 'utf8')
        const lines = content.split(/\r?\n/g)
        const startLine = Math.max(1, Math.floor(args.startLine ?? 1))
        const endLine = Math.max(startLine, Math.floor(args.endLine ?? lines.length))
        const selected = lines.slice(startLine - 1, endLine)
        return {
          path: toReadableFilePath(resolved, roots),
          startLine,
          endLine: Math.min(endLine, lines.length),
          content: selected.join('\n'),
        }
      },
    })

    const globTool = tool({
      description: 'Find files by glob pattern in workspace.',
      parameters: jsonSchema<{
        pattern: string
        rootPath?: string
        maxResults?: number
      }>({
        type: 'object',
        properties: {
          pattern: { type: 'string', description: 'Glob pattern like **/*.ts or src/**/*.tsx' },
          rootPath: { type: 'string' },
          maxResults: { type: 'number', minimum: 1, maximum: 500 },
        },
        required: ['pattern'],
        additionalProperties: false,
      }),
      execute: async (args) => {
        const root = normalizePath(args.rootPath ?? process.cwd())
        if (!isPathWithinRoots(root, roots)) {
          throw new Error('rootPath is outside workspace.')
        }
        const pattern = args.pattern.trim()
        if (!pattern) throw new Error('pattern is required.')
        const maxResults = Math.min(500, Math.max(1, Math.floor(args.maxResults ?? 100)))
        const matcher = globPatternToRegExp(pattern)
        const files: string[] = []
        const stack = [root]
        let scanned = 0

        while (stack.length > 0 && files.length < maxResults && scanned < MAX_SEARCH_FILES) {
          const current = stack.pop()
          if (!current) break
          const entries = fs.readdirSync(current, { withFileTypes: true })
          for (const entry of entries) {
            if (entry.name.startsWith('.')) continue
            const fullPath = path.join(current, entry.name)
            scanned += 1
            if (entry.isDirectory()) {
              stack.push(fullPath)
              continue
            }
            if (!entry.isFile()) continue

            const relative = toReadableFilePath(fullPath, [root])
            if (matcher.test(relative.replaceAll(path.sep, '/'))) {
              files.push(toReadableFilePath(fullPath, roots))
              if (files.length >= maxResults) break
            }
          }
        }

        return {
          pattern,
          rootPath: toReadableFilePath(root, roots),
          files,
        }
      },
    })

    const rgTool = tool({
      description: 'Search file content by JavaScript regular expression in workspace.',
      parameters: jsonSchema<{
        pattern: string
        rootPath?: string
        maxResults?: number
        caseInsensitive?: boolean
      }>({
        type: 'object',
        properties: {
          pattern: { type: 'string' },
          rootPath: { type: 'string' },
          maxResults: { type: 'number', minimum: 1, maximum: 500 },
          caseInsensitive: { type: 'boolean' },
        },
        required: ['pattern'],
        additionalProperties: false,
      }),
      execute: async (args) => {
        const root = normalizePath(args.rootPath ?? process.cwd())
        if (!isPathWithinRoots(root, roots)) {
          throw new Error('rootPath is outside workspace.')
        }
        const flags = args.caseInsensitive ? 'i' : undefined
        const regex = new RegExp(args.pattern, flags)
        const maxResults = Math.min(500, Math.max(1, Math.floor(args.maxResults ?? MAX_SEARCH_RESULTS)))
        const matches: Array<{ path: string; line: number; content: string }> = []
        const stack = [root]
        let scanned = 0

        while (stack.length > 0 && matches.length < maxResults && scanned < MAX_SEARCH_FILES) {
          const current = stack.pop()
          if (!current) break
          const entries = fs.readdirSync(current, { withFileTypes: true })
          for (const entry of entries) {
            if (entry.name.startsWith('.')) continue
            const fullPath = path.join(current, entry.name)
            scanned += 1
            if (entry.isDirectory()) {
              stack.push(fullPath)
              continue
            }
            if (!entry.isFile()) continue

            const stat = fs.statSync(fullPath)
            if (stat.size > MAX_TOOL_FILE_BYTES) continue

            const content = fs.readFileSync(fullPath, 'utf8')
            const lines = content.split(/\r?\n/g)
            let fileMatches = 0
            for (let i = 0; i < lines.length; i += 1) {
              if (!regex.test(lines[i])) continue
              matches.push({
                path: toReadableFilePath(fullPath, roots),
                line: i + 1,
                content: lines[i],
              })
              fileMatches += 1
              if (fileMatches >= MAX_FILE_MATCHES || matches.length >= maxResults) break
            }
          }
        }

        return {
          pattern: args.pattern,
          rootPath: toReadableFilePath(root, roots),
          matches,
        }
      },
    })

    const webFetchTool = tool({
      description: 'Fetch a web page over HTTPS and return trimmed plain text.',
      parameters: jsonSchema<{
        url: string
        maxChars?: number
      }>({
        type: 'object',
        properties: {
          url: { type: 'string', description: 'HTTP or HTTPS URL' },
          maxChars: { type: 'number', minimum: 500, maximum: 20000 },
        },
        required: ['url'],
        additionalProperties: false,
      }),
      execute: async (args) => {
        const url = new URL(args.url)
        if (url.protocol !== 'https:' && url.protocol !== 'http:') {
          throw new Error('Only http/https URLs are allowed.')
        }
        const response = await fetch(url.toString(), {
          method: 'GET',
          headers: {
            'User-Agent': 'Doiy-Agent/1.0',
          },
        })
        if (!response.ok) {
          throw new Error(`HTTP ${response.status}`)
        }
        const text = await response.text()
        const maxChars = Math.min(20000, Math.max(500, Math.floor(args.maxChars ?? 5000)))
        return {
          url: url.toString(),
          status: response.status,
          content: text.slice(0, maxChars),
        }
      },
    })

    return {
      read: readTool,
      glob: globTool,
      rg: rgTool,
      web_fetch: webFetchTool,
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
