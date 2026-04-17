import { getLogger } from '../logging/LoggerService'
import { EmbeddingService } from './EmbeddingService'
import { CitationBuilderService } from './CitationBuilderService'
import { LexicalSearchService } from './LexicalSearchService'
import { RerankService } from './RerankService'
import type { RetrievalChunk, SearchResult } from './types'
import { VectorSearchService } from './VectorSearchService'

const DEFAULT_TOP_K = 8
const DEFAULT_K_VECTOR = 40
const DEFAULT_K_FTS = 40
const DEFAULT_K_RERANK_IN = 30
const RRF_K = 60

const logger = getLogger('retrieval.hybrid')

type RrfAccumulator = {
  chunk: RetrievalChunk
  score: number
  vectorRank?: number
  ftsRank?: number
}

function fuseWithRrf(
  vectorChunks: Array<{ chunk: RetrievalChunk; score: number }>,
  lexicalChunks: Array<{ chunk: RetrievalChunk; score: number }>,
): RrfAccumulator[] {
  const map = new Map<string, RrfAccumulator>()

  for (let index = 0; index < vectorChunks.length; index += 1) {
    const item = vectorChunks[index]
    const rank = index + 1
    const existing = map.get(item.chunk.id)

    if (existing) {
      existing.score += 1 / (RRF_K + rank)
      existing.vectorRank = rank
      continue
    }

    map.set(item.chunk.id, {
      chunk: item.chunk,
      score: 1 / (RRF_K + rank),
      vectorRank: rank,
    })
  }

  for (let index = 0; index < lexicalChunks.length; index += 1) {
    const item = lexicalChunks[index]
    const rank = index + 1
    const existing = map.get(item.chunk.id)

    if (existing) {
      existing.score += 1 / (RRF_K + rank)
      existing.ftsRank = rank
      continue
    }

    map.set(item.chunk.id, {
      chunk: item.chunk,
      score: 1 / (RRF_K + rank),
      ftsRank: rank,
    })
  }

  return Array.from(map.values()).sort((a, b) => b.score - a.score)
}

function reorderByChunkIds(candidates: RetrievalChunk[], orderedChunkIds: string[]): RetrievalChunk[] {
  const candidateById = new Map(candidates.map((chunk) => [chunk.id, chunk]))
  const ordered: RetrievalChunk[] = []
  const seen = new Set<string>()

  for (const chunkId of orderedChunkIds) {
    const chunk = candidateById.get(chunkId)
    if (!chunk) continue
    if (seen.has(chunkId)) continue
    ordered.push(chunk)
    seen.add(chunkId)
  }

  for (const chunk of candidates) {
    if (seen.has(chunk.id)) continue
    ordered.push(chunk)
  }

  return ordered
}

export class HybridSearchService {
  constructor(
    private readonly embeddingService: EmbeddingService,
    private readonly vectorSearchService: VectorSearchService,
    private readonly lexicalSearchService: LexicalSearchService,
    private readonly rerankService: RerankService,
    private readonly citationBuilderService: CitationBuilderService,
  ) {}

  async search(input: {
    question: string
    mode: 'global' | 'focused'
    contextDocumentIds?: string[]
    topK?: number
  }): Promise<SearchResult> {
    const topK = Math.max(1, input.topK ?? DEFAULT_TOP_K)
    const question = input.question.trim()

    if (!question) {
      return {
        chunks: [],
        citations: [],
        searchMeta: {
          model: this.embeddingService.getModelName(),
          topK,
          scope: input.mode,
          recall: { vector: 0, fts: 0 },
          fusion: {
            strategy: 'rrf',
            rrfK: RRF_K,
            candidateCount: 0,
          },
          rerankModel: '',
          rerankLatencyMs: 0,
          fallbackUsed: true,
        },
      }
    }

    const embeddings = await this.embeddingService.embedBatch([{ id: 'query', text: question }])
    const queryVector = embeddings[0]?.vector ?? []

    const vectorResults = this.vectorSearchService.searchWithScores(
      queryVector,
      input.contextDocumentIds,
      DEFAULT_K_VECTOR,
    )

    const lexicalResults = this.lexicalSearchService.searchWithScores(
      question,
      input.contextDocumentIds,
      DEFAULT_K_FTS,
    )

    const fused = fuseWithRrf(vectorResults, lexicalResults)
    const rerankCandidates = fused.slice(0, DEFAULT_K_RERANK_IN).map((item) => item.chunk)

    let rerankModel = ''
    let rerankLatencyMs = 0
    let fallbackUsed = false

    let finalRankedChunks = rerankCandidates
    if (rerankCandidates.length > 0) {
      try {
        const reranked = await this.rerankService.rerank(question, rerankCandidates)
        rerankModel = reranked.modelId
        rerankLatencyMs = reranked.latencyMs
        finalRankedChunks = reorderByChunkIds(rerankCandidates, reranked.orderedChunkIds)
      } catch (error) {
        fallbackUsed = true
        rerankLatencyMs = 0
        rerankModel = ''
        logger.warn({
          questionPreview: question.slice(0, 200),
          candidateCount: rerankCandidates.length,
          error: error instanceof Error ? error.message : String(error),
        }, 'rerank failed, fallback to fusion ranking')
      }
    }

    const chunks = finalRankedChunks.slice(0, topK)
    const citations = this.citationBuilderService.fromChunks(chunks).map((citation) => ({
      chunkId: citation.chunkId ?? '',
      documentId: citation.documentId,
      documentName: citation.documentName ?? '文档片段',
      startOffset: citation.startOffset,
      endOffset: citation.endOffset,
      offsetScope: citation.offsetScope,
      page: citation.page,
      paragraph: citation.paragraph,
      quote: citation.quote ?? '',
    }))

    logger.info({
      scope: input.mode,
      topK,
      vectorRecall: vectorResults.length,
      ftsRecall: lexicalResults.length,
      fusedCandidates: fused.length,
      rerankCandidates: rerankCandidates.length,
      rerankLatencyMs,
      fallbackUsed,
      outputChunks: chunks.length,
    }, 'hybrid search completed')

    return {
      chunks,
      citations,
      searchMeta: {
        model: this.embeddingService.getModelName(),
        topK,
        scope: input.mode,
        recall: {
          vector: vectorResults.length,
          fts: lexicalResults.length,
        },
        fusion: {
          strategy: 'rrf',
          rrfK: RRF_K,
          candidateCount: fused.length,
        },
        rerankModel,
        rerankLatencyMs,
        fallbackUsed,
      },
    }
  }
}
