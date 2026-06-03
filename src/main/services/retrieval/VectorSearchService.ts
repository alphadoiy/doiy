import type { RetrievalChunk } from './types'
import type { RetrievalRepository } from './RetrievalRepository'

function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length === 0 || b.length === 0 || a.length !== b.length) return -1
  let dot = 0
  let normA = 0
  let normB = 0
  for (let i = 0; i < a.length; i += 1) {
    dot += a[i] * b[i]
    normA += a[i] * a[i]
    normB += b[i] * b[i]
  }
  if (normA === 0 || normB === 0) return -1
  return dot / (Math.sqrt(normA) * Math.sqrt(normB))
}

export class VectorSearchService {
  constructor(private readonly repository: RetrievalRepository) {}

  searchWithScores(queryVector: number[], documentIds: string[] | undefined, topK: number): Array<{ chunk: RetrievalChunk; score: number }> {
    const rows = this.repository.listChunkEmbeddings(documentIds)
    return rows
      .map((row) => ({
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
        score: cosineSimilarity(queryVector, row.vector),
      }))
      .filter((item) => item.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, topK)
  }

  search(queryVector: number[], documentIds: string[] | undefined, topK: number): RetrievalChunk[] {
    return this.searchWithScores(queryVector, documentIds, topK).map((item) => item.chunk)
  }
}
