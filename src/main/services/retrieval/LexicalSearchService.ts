import type { RetrievalChunk } from './types'
import { getLogger } from '../logging/LoggerService'
import { RetrievalRepository } from './RetrievalRepository'

function buildFtsQuery(question: string): string {
  const normalized = question
    .replace(/["'`]/g, ' ')
    .replace(/[()\[\]{}:;!?.,，。！？；：、]+/g, ' ')
    .trim()

  if (!normalized) return ''

  const terms = normalized
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 16)

  if (terms.length > 1) {
    return terms.map((term) => `${term}*`).join(' OR ')
  }

  return `${terms[0]}*`
}

const logger = getLogger('retrieval.lexical')

export class LexicalSearchService {
  constructor(private readonly repository: RetrievalRepository) {}

  searchWithScores(question: string, documentIds: string[] | undefined, topK: number): Array<{ chunk: RetrievalChunk; score: number }> {
    const query = buildFtsQuery(question)
    if (!query) return []

    const rows = this.repository.searchLexicalChunks(query, documentIds, topK)
    const results = rows.map((row) => ({
      chunk: {
        id: row.id,
        documentId: row.documentId,
        documentName: row.documentName,
        chunkIndex: row.chunkIndex,
        chunkIdentity: row.chunkIdentity,
        regionType: row.regionType,
        regionKey: row.regionKey,
        regionHash: row.regionHash,
        content: row.content,
        contentHash: row.contentHash,
        charCount: row.charCount,
        tokenCount: row.tokenCount,
        startOffset: row.startOffset,
        endOffset: row.endOffset,
        offsetScope: row.offsetScope,
        page: row.page,
        paragraph: row.paragraph,
        sectionTitle: row.sectionTitle,
      },
      score: row.lexicalScore,
    }))

    logger.info({
      topK,
      queryPreview: query.slice(0, 200),
      documentScopeCount: documentIds?.length ?? 0,
      recallCount: results.length,
    }, 'lexical search completed')

    return results
  }
}
