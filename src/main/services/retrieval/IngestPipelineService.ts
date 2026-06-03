import { getDocumentById } from '../knowledge'
import { getLogger } from '../logging/LoggerService'
import type { ChunkingService } from './ChunkingService'
import type { EmbeddingService } from './EmbeddingService'
import type { RetrievalRepository } from './RetrievalRepository'
import type { IngestResult, RetrievalChunk } from './types'

const logger = getLogger('retrieval.ingest.pipeline')

export class IngestPipelineService {
  constructor(
    private readonly chunkingService: ChunkingService,
    private readonly embeddingService: EmbeddingService,
    private readonly repository: RetrievalRepository,
  ) {}

  async ingestDocument(input: {
    documentId: string
    targetContentVersion?: string
    activeJobId?: string
  }): Promise<IngestResult> {
    const startedAt = Date.now()
    logger.info({
      documentId: input.documentId,
      targetContentVersion: input.targetContentVersion,
      activeJobId: input.activeJobId,
    }, 'ingest started')

    const document = getDocumentById(input.documentId)
    if (!document) {
      logger.error({ documentId: input.documentId }, 'ingest failed: document not found')
      throw new Error(`Document not found: ${input.documentId}`)
    }

    const now = Date.now()
    const extracted = await this.chunkingService.extractNormalizedText(document)
    const contentVersion = this.chunkingService.computeContentVersion(extracted.text)
    logger.info({
      documentId: document.id,
      fileType: document.fileType,
      contentVersion,
      normalizedChars: extracted.text.length,
      regionCount: extracted.regions.length,
      skipped: extracted.skipped,
      skipReason: extracted.skipReason,
    }, 'document text extracted')

    const currentStatus = this.repository.getIndexStatus(document.id)

    this.repository.upsertIndexStatus({
      documentId: document.id,
      status: 'indexing',
      chunkCount: currentStatus?.chunkCount ?? 0,
      contentVersion,
      indexedVersion: currentStatus?.indexedVersion,
      activeJobId: input.activeJobId ?? currentStatus?.activeJobId ?? null,
      lastIndexedAt: currentStatus?.lastIndexedAt ?? null,
      errorMessage: null,
      updatedAt: now,
    })

    if (input.targetContentVersion && input.targetContentVersion !== contentVersion) {
      logger.warn({
        documentId: document.id,
        targetContentVersion: input.targetContentVersion,
        actualContentVersion: contentVersion,
      }, 'ingest superseded before indexing')
      return {
        documentId: document.id,
        status: 'stale',
        chunkCount: currentStatus?.chunkCount ?? 0,
        contentVersion,
        indexedVersion: currentStatus?.indexedVersion,
        superseded: true,
      }
    }

    if (extracted.skipped) {
      this.repository.deleteDocumentArtifacts(document.id)
      this.repository.upsertIndexStatus({
        documentId: document.id,
        status: 'skipped',
        chunkCount: 0,
        contentVersion,
        indexedVersion: undefined,
        activeJobId: null,
        lastIndexedAt: now,
        errorMessage: extracted.skipReason ?? null,
        updatedAt: now,
      })
      logger.info({
        documentId: document.id,
        status: 'skipped',
        contentVersion,
        durationMs: Date.now() - startedAt,
        skipReason: extracted.skipReason,
      }, 'ingest skipped')
      return {
        documentId: document.id,
        status: 'skipped',
        chunkCount: 0,
        contentVersion,
      }
    }

    const chunks = this.chunkingService.buildChunks(document, extracted.regions)

    // Web parsing may involve live network fetches; avoid a second fetch pass here.
    // For web docs, we rely on scheduler/trigger level idempotency and the first-pass
    // content version. For local docs, keep the race check by re-reading source.
    const shouldRecheckSource = document.fileType !== 'web'
    if (shouldRecheckSource) {
      const latestExtracted = await this.chunkingService.extractNormalizedText(document)
      const latestVersion = this.chunkingService.computeContentVersion(latestExtracted.text)
      if (latestVersion !== contentVersion) {
        this.repository.upsertIndexStatus({
          documentId: document.id,
          status: 'stale',
          chunkCount: currentStatus?.chunkCount ?? 0,
          contentVersion: latestVersion,
          indexedVersion: currentStatus?.indexedVersion,
          activeJobId: null,
          lastIndexedAt: currentStatus?.lastIndexedAt ?? null,
          errorMessage: null,
          updatedAt: Date.now(),
        })
        logger.warn({
          documentId: document.id,
          oldContentVersion: contentVersion,
          latestContentVersion: latestVersion,
        }, 'ingest superseded before persistence')
        return {
          documentId: document.id,
          status: 'stale',
          chunkCount: currentStatus?.chunkCount ?? 0,
          contentVersion: latestVersion,
          indexedVersion: currentStatus?.indexedVersion,
          superseded: true,
        }
      }
    }

    if (!shouldRecheckSource) {
      logger.debug({ documentId: document.id, fileType: document.fileType }, 'skip second source recheck')
    }

    const activeEmbeddingModel = this.embeddingService.getModelName()
    const existingChunks = this.repository.listDocumentChunkEmbeddings(document.id)
    const existingByIdentity = new Map(existingChunks.map((chunk) => [chunk.chunkIdentity, chunk]))

    const reusedVectorByChunkId = new Map<string, number[]>()
    const chunksToEmbed: RetrievalChunk[] = []

    for (const chunk of chunks) {
      const existing = existingByIdentity.get(chunk.chunkIdentity)
      if (existing) {
        chunk.id = existing.id
      }

      const canReuseEmbedding = Boolean(
        existing
        && existing.contentHash === chunk.contentHash
        && existing.modelName === activeEmbeddingModel
        && existing.vector.length > 0,
      )

      if (canReuseEmbedding && existing) {
        reusedVectorByChunkId.set(chunk.id, existing.vector)
      } else {
        chunksToEmbed.push(chunk)
      }
    }

    logger.info({
      documentId: document.id,
      chunkCount: chunks.length,
      toEmbedCount: chunksToEmbed.length,
      reusedEmbeddingCount: reusedVectorByChunkId.size,
      existingChunkCount: existingChunks.length,
      embeddingModel: activeEmbeddingModel,
    }, 'chunk diff computed')

    const embedded = await this.embeddingService.embedBatch(
      chunksToEmbed.map((chunk) => ({ id: chunk.id, text: chunk.content })),
    )
    const embeddedByChunkId = new Map(embedded.map((item) => [item.id, item.vector]))

    const embeddings = chunks.map((chunk) => {
      const reused = reusedVectorByChunkId.get(chunk.id)
      const fresh = embeddedByChunkId.get(chunk.id)
      const vector = reused ?? fresh

      if (!vector) {
        throw new Error(`MISSING_EMBEDDING_VECTOR: ${chunk.id}`)
      }

      return {
        chunkId: chunk.id,
        modelName: activeEmbeddingModel,
        vector,
      }
    })

    this.repository.replaceDocumentIndex(document.id, chunks, embeddings)
    logger.info({
      documentId: document.id,
      chunkCount: chunks.length,
      embeddingCount: chunksToEmbed.length,
      reusedEmbeddingCount: reusedVectorByChunkId.size,
    }, 'document index replaced')

    this.repository.upsertIndexStatus({
      documentId: document.id,
      status: 'ready',
      chunkCount: chunks.length,
      contentVersion,
      indexedVersion: contentVersion,
      activeJobId: null,
      lastIndexedAt: Date.now(),
      errorMessage: null,
      updatedAt: Date.now(),
    })

    logger.info({
      documentId: document.id,
      status: 'ready',
      chunkCount: chunks.length,
      embeddingCount: chunksToEmbed.length,
      reusedEmbeddingCount: reusedVectorByChunkId.size,
      contentVersion,
      durationMs: Date.now() - startedAt,
    }, 'ingest completed')

    return {
      documentId: document.id,
      status: 'ready',
      chunkCount: chunks.length,
      embeddingCount: chunksToEmbed.length,
      reusedEmbeddingCount: reusedVectorByChunkId.size,
      contentVersion,
      indexedVersion: contentVersion,
    }
  }

  markFailed(documentId: string, errorMessage: string, activeJobId?: string): void {
    logger.error({ documentId, activeJobId, errorMessage }, 'ingest failed')
    const current = this.repository.getIndexStatus(documentId)
    this.repository.upsertIndexStatus({
      documentId,
      status: 'failed',
      chunkCount: current?.chunkCount ?? 0,
      contentVersion: current?.contentVersion,
      indexedVersion: current?.indexedVersion,
      activeJobId: activeJobId ?? null,
      lastIndexedAt: current?.lastIndexedAt ?? null,
      errorMessage,
      updatedAt: Date.now(),
    })
  }
}
