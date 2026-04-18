import type { App } from 'electron'
import { getAllDocuments, getDocumentById, getDocumentsByNoteId } from '../knowledge'
import { getLogger } from '../logging/LoggerService'
import { ChunkingService } from './ChunkingService'
import { CitationBuilderService } from './CitationBuilderService'
import { EmbeddingService } from './EmbeddingService'
import { HybridSearchService } from './HybridSearchService'
import { IngestPipelineService } from './IngestPipelineService'
import { LexicalSearchService } from './LexicalSearchService'
import { RetrievalRepository } from './RetrievalRepository'
import { RerankService } from './RerankService'
import { VectorSearchService } from './VectorSearchService'
import type { IngestTrigger } from './types'

let repository: RetrievalRepository | null = null
let chunkingService: ChunkingService | null = null
let embeddingService: EmbeddingService | null = null
let ingestPipelineService: IngestPipelineService | null = null
let hybridSearchService: HybridSearchService | null = null
let citationBuilderService: CitationBuilderService | null = null
const logger = getLogger('retrieval.ingest.scheduler')

export function initRetrievalServices(app: App): void {
  if (repository && ingestPipelineService && hybridSearchService) return

  repository = new RetrievalRepository()
  chunkingService = new ChunkingService()
  embeddingService = new EmbeddingService(app)
  citationBuilderService = new CitationBuilderService()
  const vectorSearchService = new VectorSearchService(repository)
  const lexicalSearchService = new LexicalSearchService(repository)
  const rerankService = new RerankService(app)
  ingestPipelineService = new IngestPipelineService(chunkingService, embeddingService, repository)
  hybridSearchService = new HybridSearchService(
    embeddingService,
    vectorSearchService,
    lexicalSearchService,
    rerankService,
    citationBuilderService,
  )
  logger.info({}, 'retrieval services initialized')
}

export function getRetrievalRepository(): RetrievalRepository {
  if (!repository) throw new Error('Retrieval services not initialized')
  return repository
}

export function getIngestPipelineService(): IngestPipelineService {
  if (!ingestPipelineService) throw new Error('Retrieval services not initialized')
  return ingestPipelineService
}

export function getHybridSearchService(): HybridSearchService {
  if (!hybridSearchService) throw new Error('Retrieval services not initialized')
  return hybridSearchService
}

export function getCitationBuilderService(): CitationBuilderService {
  if (!citationBuilderService) throw new Error('Retrieval services not initialized')
  return citationBuilderService
}

export async function computeDocumentContentVersion(documentId: string): Promise<string | null> {
  const document = getDocumentById(documentId)
  if (!document) return null
  if (!chunkingService) throw new Error('Retrieval services not initialized')
  const extracted = await chunkingService.extractNormalizedText(
    document,
    document.fileType === 'web'
      ? {
          // Scheduling preflight must avoid network fetch to keep enqueue fast
          // and prevent duplicate web fetches before ingest actually runs.
          allowWebLiveFetch: false,
          allowWebFallback: false,
        }
      : undefined,
  )
  return chunkingService.computeContentVersion(extracted.text)
}

export async function scheduleDocumentIngest(documentId: string, trigger: IngestTrigger): Promise<void> {
  const document = getDocumentById(documentId)
  if (!document) {
    logger.warn({ documentId, trigger }, 'skip scheduling ingest: document not found')
    return
  }
  const shouldPrefetchVersion = document.fileType !== 'web'
  const targetContentVersion = shouldPrefetchVersion
    ? await computeDocumentContentVersion(documentId)
    : null
  const current = getRetrievalRepository().getIndexStatus(documentId)
  const nextStatus = shouldPrefetchVersion
    && current?.indexedVersion
    && current.indexedVersion !== targetContentVersion
    ? 'stale'
    : 'pending'
  getRetrievalRepository().upsertIndexStatus({
    documentId,
    status: nextStatus,
    chunkCount: current?.chunkCount ?? 0,
    contentVersion: shouldPrefetchVersion
      ? targetContentVersion ?? undefined
      : current?.contentVersion,
    indexedVersion: current?.indexedVersion,
    activeJobId: current?.activeJobId ?? null,
    lastIndexedAt: current?.lastIndexedAt ?? null,
    errorMessage: null,
    updatedAt: Date.now(),
  })
  logger.info({
    documentId,
    trigger,
    nextStatus,
    targetContentVersion,
    prefetchSkipped: !shouldPrefetchVersion,
    indexedVersion: current?.indexedVersion,
  }, 'ingest scheduled')
  const { getAgentOrchestrator } = await import('../agent')
  const idempotencyKey = targetContentVersion
    ? `ingest:${documentId}:${targetContentVersion}`
    : undefined
  getAgentOrchestrator().startJob({
    taskType: 'ingest',
    payload: {
      documentId,
      targetContentVersion,
      trigger,
    },
    idempotencyKey,
  })
}

export async function scheduleNoteLinkedDocumentIngest(noteId: string): Promise<void> {
  const documents = getDocumentsByNoteId(noteId)
  logger.info({ noteId, linkedDocumentCount: documents.length }, 'schedule linked note ingest')
  for (const document of documents) {
    await scheduleDocumentIngest(document.id, 'note-update')
  }
}

export async function recoverPendingIndexes(): Promise<void> {
  const statuses = getRetrievalRepository().listStatusesNeedingRecovery()
  logger.info({ statusCount: statuses.length }, 'recovering pending indexes')
  const recoveredIds = new Set(statuses.map((item) => item.documentId))
  for (const status of statuses) {
    await scheduleDocumentIngest(status.documentId, 'startup-recovery')
  }
  for (const document of getAllDocuments()) {
    const status = getRetrievalRepository().getIndexStatus(document.id)
    if (recoveredIds.has(document.id)) continue
    if (!status) {
      await scheduleDocumentIngest(document.id, 'startup-recovery')
      continue
    }
    if (status.contentVersion && status.indexedVersion && status.contentVersion !== status.indexedVersion) {
      await scheduleDocumentIngest(document.id, 'startup-recovery')
    }
  }
}
