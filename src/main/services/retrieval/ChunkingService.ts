import { createHash, randomUUID } from 'node:crypto'
import type { Document } from '@/shared/ipc'
import { getDocumentParserRegistry, type ParseInput } from '../parsing'
import type { RegionText, RetrievalChunk } from './types'

const CHUNK_TARGET_CHARS = 1200
const CHUNK_OVERLAP_CHARS = 180

export type ExtractedDocumentText = {
  documentId: string
  documentName: string
  text: string
  regions: RegionText[]
  skipped: boolean
  skipReason?: string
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

export class ChunkingService {
  private readonly parserRegistry = getDocumentParserRegistry()

  async extractNormalizedText(
    document: Document,
    options?: ParseInput['options'],
  ): Promise<ExtractedDocumentText> {
    const input: ParseInput = {
      document,
      options: {
        strictMarkdownNegotiation: true,
        allowWebFallback: true,
        allowWebLiveFetch: true,
        ...options,
      },
    }
    return this.parserRegistry.parse(input)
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
