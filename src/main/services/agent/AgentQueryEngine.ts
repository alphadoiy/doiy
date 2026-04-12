import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { lexicalJsonToMarkdown } from '@/shared/editor/config'
import { getAllDocuments, getDocumentById, getDocumentFilePath, readDocumentContent } from '../knowledge'
import { getDatabase } from '../database'
import type { AgentCitation, AgentQueryRequest, AgentQueryResult } from './types'

type QueryChunk = {
  documentId: string
  documentName: string
  quote: string
  score: number
  page?: number
  paragraph?: number
}

const MAX_GLOBAL_DOCS = 50
const MAX_PDF_PAGES = 3
const MAX_CITATIONS = 5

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

function buildAnswer(question: string, chunks: QueryChunk[]): string {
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
  async execute(request: AgentQueryRequest, runId: string): Promise<AgentQueryResult> {
    const question = request.question.trim()
    if (!question) {
      throw new Error('Question is required.')
    }

    const docs = this.pickCandidateDocuments(request)
    const questionTokens = tokenize(question)
    const chunks = await this.collectChunks(docs)

    for (const chunk of chunks) {
      chunk.score = scoreChunk(questionTokens, chunk.quote)
    }

    const ranked = chunks
      .filter((chunk) => chunk.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, MAX_CITATIONS)

    const citations = ranked.map(toAgentCitation)
    this.persistCitations(runId, citations)

    return {
      answer: buildAnswer(question, ranked),
      citations,
      runId,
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
