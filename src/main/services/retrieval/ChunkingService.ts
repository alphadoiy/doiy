import fs from 'node:fs'
import path from 'node:path'
import { createHash, randomUUID } from 'node:crypto'
import { pathToFileURL } from 'node:url'
import { lexicalJsonToMarkdown } from '@/shared/editor/config'
import type { Document } from '@/shared/ipc'
import { getDocumentFilePath, readDocumentContent } from '../knowledge'
import { getLogger } from '../logging/LoggerService'
import type { RegionText, RetrievalChunk } from './types'

const CHUNK_TARGET_CHARS = 1200
const CHUNK_OVERLAP_CHARS = 180

const logger = getLogger('retrieval.chunking')

export type ExtractedDocumentText = {
  documentId: string
  documentName: string
  text: string
  regions: RegionText[]
  skipped: boolean
  skipReason?: string
}

function normalizeText(text: string): string {
  return text
    .replace(/\r\n/g, '\n')
    .replace(/\u0000/g, ' ')
    .replace(/[\t\f\v]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ ]{2,}/g, ' ')
    .trim()
}

function estimateTokenCount(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4))
}

function hashContent(text: string): string {
  return createHash('sha256').update(text).digest('hex')
}

function buildChunkIdentity(documentId: string, regionType: 'page' | 'section', regionKey: string, localChunkOrdinal: number): string {
  return hashContent(`${documentId}::${regionType}::${regionKey}::${localChunkOrdinal}`)
}

function slugifyHeading(input: string): string {
  const slug = input
    .trim()
    .toLowerCase()
    .replace(/[\s_]+/g, '-')
    .replace(/[^\p{L}\p{N}-]+/gu, '')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')

  return slug || 'section'
}

function splitMarkdownSections(normalizedText: string): RegionText[] {
  if (!normalizedText) return []

  const regions: RegionText[] = []
  const headingSeen = new Map<string, number>()
  const headingRegex = /^#{1,6}\s+(.+)$/gm
  const headings: Array<{ index: number; title: string }> = []

  let match = headingRegex.exec(normalizedText)
  while (match) {
    headings.push({ index: match.index, title: match[1].trim() })
    match = headingRegex.exec(normalizedText)
  }

  const pushRegion = (rawStart: number, rawEnd: number, regionKey: string, sectionTitle?: string) => {
    const raw = normalizedText.slice(rawStart, rawEnd)
    const trimmed = raw.trim()
    if (!trimmed) return
    const leadingTrim = raw.indexOf(trimmed)
    const startOffset = rawStart + Math.max(0, leadingTrim)
    regions.push({
      regionType: 'section',
      regionKey,
      regionHash: hashContent(trimmed),
      text: trimmed,
      regionStartOffset: startOffset,
      sectionTitle,
    })
  }

  if (headings.length === 0) {
    pushRegion(0, normalizedText.length, 'section:root')
    return regions
  }

  if (headings[0].index > 0) {
    pushRegion(0, headings[0].index, 'section:root')
  }

  for (let i = 0; i < headings.length; i += 1) {
    const current = headings[i]
    const next = headings[i + 1]
    const rawStart = current.index
    const rawEnd = next ? next.index : normalizedText.length
    const slug = slugifyHeading(current.title)
    const seen = headingSeen.get(slug) ?? 0
    headingSeen.set(slug, seen + 1)
    const regionKey = `section:${slug}:${seen + 1}`
    pushRegion(rawStart, rawEnd, regionKey, current.title)
  }

  return regions
}

async function readPdfRegions(document: Document): Promise<RegionText[]> {
  const sourcePath = getDocumentFilePath(document)
  logger.info({ documentId: document.id, sourcePath }, 'pdf text extraction started')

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
  logger.info({ documentId: document.id, pageCount: pdfDoc.numPages }, 'pdf opened')

  const regions: RegionText[] = []

  for (let pageNumber = 1; pageNumber <= pdfDoc.numPages; pageNumber += 1) {
    const page = await pdfDoc.getPage(pageNumber)
    const textContent = await page.getTextContent()
    const text = normalizeText(
      textContent.items
        .map((item) => ('str' in item ? String(item.str) : ''))
        .join(' '),
    )

    if (!text) continue

    regions.push({
      regionType: 'page',
      regionKey: `page:${pageNumber}`,
      regionHash: hashContent(text),
      text,
      regionStartOffset: 0,
      page: pageNumber,
      sectionTitle: `Page ${pageNumber}`,
    })
  }

  await pdfDoc.destroy()

  logger.info({
    documentId: document.id,
    extractedPageCount: regions.length,
    normalizedChars: regions.reduce((sum, region) => sum + region.text.length, 0),
  }, 'pdf text extraction completed')

  return regions
}

export class ChunkingService {
  async extractNormalizedText(document: Document): Promise<ExtractedDocumentText> {
    if (document.fileType === 'web') {
      const content = readDocumentContent(document.id)
      const raw = typeof content.content === 'string' ? content.content : ''
      const normalized = normalizeText(raw)
      const onlyPlaceholder = raw.includes('当前版本仅保存链接占位内容')

      const regions = onlyPlaceholder
        ? []
        : splitMarkdownSections(normalized)

      return {
        documentId: document.id,
        documentName: document.originalName,
        text: normalized,
        regions,
        skipped: onlyPlaceholder,
        skipReason: onlyPlaceholder ? 'WEB_PLACEHOLDER_NOT_INDEXABLE' : undefined,
      }
    }

    if (document.fileType === 'pdf') {
      const regions = await readPdfRegions(document)
      return {
        documentId: document.id,
        documentName: document.originalName,
        text: regions.map((region) => `[${region.regionKey}]\n${region.text}`).join('\n\n'),
        regions,
        skipped: false,
      }
    }

    const contentResult = readDocumentContent(document.id)
    const raw = typeof contentResult.content === 'string'
      ? document.fileType === 'note'
        ? lexicalJsonToMarkdown(contentResult.content)
        : contentResult.content
      : ''

    const normalized = normalizeText(raw)
    const regions = splitMarkdownSections(normalized)

    return {
      documentId: document.id,
      documentName: document.originalName,
      text: normalized,
      regions,
      skipped: false,
    }
  }

  computeContentVersion(normalizedText: string): string {
    return hashContent(normalizedText)
  }

  buildChunks(document: Document, regions: RegionText[]): RetrievalChunk[] {
    const chunks: RetrievalChunk[] = []

    for (const region of regions) {
      if (!region.text.trim()) continue

      const paragraphs = region.text
        .split(/\n\s*\n/g)
        .map((paragraph) => paragraph.trim())
        .filter(Boolean)
      if (paragraphs.length === 0) continue

      const paragraphSpans: Array<{ text: string; start: number; end: number; index: number }> = []
      let lookupFrom = 0
      for (let i = 0; i < paragraphs.length; i += 1) {
        const paragraph = paragraphs[i]
        const start = region.text.indexOf(paragraph, lookupFrom)
        if (start < 0) continue
        const end = start + paragraph.length
        paragraphSpans.push({ text: paragraph, start, end, index: i + 1 })
        lookupFrom = end
      }
      if (paragraphSpans.length === 0) continue

      let cursor = 0
      let localChunkOrdinal = 0

      while (cursor < paragraphSpans.length) {
        const startCursor = cursor
        const startSpan = paragraphSpans[startCursor]
        let endCursor = startCursor
        let endSpan = startSpan
        while (endCursor + 1 < paragraphSpans.length) {
          const candidateEnd = paragraphSpans[endCursor + 1]
          const candidateLength = candidateEnd.end - startSpan.start
          if (candidateLength > CHUNK_TARGET_CHARS && endCursor >= startCursor) break
          endCursor += 1
          endSpan = candidateEnd
        }

        const rawSlice = region.text.slice(startSpan.start, endSpan.end)
        const finalContent = rawSlice.trim()
        if (!finalContent) {
          cursor = endCursor + 1
          continue
        }

        const leadingTrim = rawSlice.indexOf(finalContent)
        const localStartOffset = startSpan.start + Math.max(0, leadingTrim)
        const localEndOffset = localStartOffset + finalContent.length
        const isPageScope = region.regionType === 'page'
        const baseOffset = isPageScope ? 0 : (region.regionStartOffset ?? 0)
        const startOffset = baseOffset + localStartOffset
        const endOffset = baseOffset + localEndOffset

        if (endOffset <= startOffset) {
          cursor = endCursor + 1
          continue
        }

        const chunkIdentity = buildChunkIdentity(
          document.id,
          region.regionType,
          region.regionKey,
          localChunkOrdinal,
        )

        chunks.push({
          id: randomUUID(),
          documentId: document.id,
          documentName: document.originalName,
          chunkIndex: chunks.length,
          chunkIdentity,
          regionType: region.regionType,
          regionKey: region.regionKey,
          regionHash: region.regionHash,
          content: finalContent,
          contentHash: hashContent(finalContent),
          charCount: finalContent.length,
          tokenCount: estimateTokenCount(finalContent),
          startOffset,
          endOffset,
          offsetScope: isPageScope ? 'region' : 'document',
          page: region.page,
          paragraph: region.regionType === 'section' ? startSpan.index : undefined,
          sectionTitle: region.sectionTitle,
        })

        localChunkOrdinal += 1
        if (endCursor + 1 >= paragraphSpans.length) {
          cursor = paragraphSpans.length
          continue
        }

        let overlapStart = endCursor + 1
        let overlapChars = 0
        while (overlapStart > startCursor) {
          const prev = paragraphSpans[overlapStart - 1]
          overlapChars += prev.text.length
          if (overlapChars >= CHUNK_OVERLAP_CHARS) break
          overlapStart -= 1
        }
        cursor = Math.max(startCursor + 1, overlapStart)
      }
    }

    return chunks
  }
}
