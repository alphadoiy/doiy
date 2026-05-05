import { getLogger } from '../logging/LoggerService'
import { getRetrievalRepository } from '../retrieval'
import { getWikiStatusRepository, scheduleWikiCleanupForSource } from '../wiki'
import { deleteDocument, getDocumentById } from './DocumentService'
import type { WikiCleanupScheduleResult } from '@/shared/ipc'

type DeleteKnowledgeDocumentTrigger = 'delete' | 'note-delete'

export type DeleteKnowledgeDocumentResult = {
  success: boolean
  documentId: string
  wikiCleanup: WikiCleanupScheduleResult
}

const logger = getLogger('knowledge.delete')

export async function deleteKnowledgeDocument(
  documentId: string,
  trigger: DeleteKnowledgeDocumentTrigger,
): Promise<DeleteKnowledgeDocumentResult> {
  const document = getDocumentById(documentId)
  const wikiStatus = getWikiStatusRepository().getStatus(documentId)
  const success = deleteDocument(documentId)
  getRetrievalRepository().deleteDocumentArtifacts(documentId)
  getWikiStatusRepository().deleteStatus(documentId)

  const needsWikiCleanup = success && wikiStatus?.status === 'succeeded'
  let wikiCleanupJobId: string | undefined
  let wikiCleanupQueued = false

  if (needsWikiCleanup) {
    try {
      wikiCleanupJobId = await scheduleWikiCleanupForSource(
        documentId,
        document?.originalName ?? documentId,
        trigger,
      )
      wikiCleanupQueued = true
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      logger.warn(
        { documentId, sourceName: document?.originalName, trigger, message },
        'failed to schedule wiki cleanup',
      )
    }
  }

  return {
    success,
    documentId,
    wikiCleanup: {
      required: needsWikiCleanup,
      queued: wikiCleanupQueued,
      jobId: wikiCleanupJobId,
      sourceId: documentId,
      sourceName: document?.originalName ?? documentId,
    },
  }
}
