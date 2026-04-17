import type { AgentCitation } from '../agent/types'
import type { RetrievalChunk } from './types'

const MAX_QUOTE_CHARS = 280

function clipQuote(text: string): string {
  return text.length <= MAX_QUOTE_CHARS ? text : `${text.slice(0, MAX_QUOTE_CHARS)}…`
}

export class CitationBuilderService {
  fromChunks(chunks: RetrievalChunk[]): AgentCitation[] {
    return chunks.map((chunk) => ({
      chunkId: chunk.id,
      documentId: chunk.documentId,
      documentName: chunk.documentName,
      startOffset: chunk.startOffset,
      endOffset: chunk.endOffset,
      offsetScope: chunk.offsetScope,
      page: chunk.page,
      paragraph: chunk.paragraph,
      quote: clipQuote(chunk.content),
    }))
  }
}
