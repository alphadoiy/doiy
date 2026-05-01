import type {
  DocumentIndexStatus,
  DocumentPipelineChangedPayload,
  DocumentPipelineThumbnailStatus,
  DocumentWikiStatus,
} from '@/shared/ipc'
import { IPC_CHANNELS } from '../../ipc/channels'
import { getDatabase } from '../database'
import { broadcastToRenderers } from '../ipc-broadcast'

type NotifyDocumentPipelineChangedInput = {
  documentId: string
  folderId?: string | null
  index?: DocumentIndexStatus
  wiki?: DocumentWikiStatus
  thumbnail?: DocumentPipelineThumbnailStatus
}

function lookupFolderId(documentId: string): string | null {
  const db = getDatabase()
  const row = db.prepare('SELECT folder_id FROM documents WHERE id = ? LIMIT 1').get(documentId) as
    | { folder_id: string }
    | undefined
  return row?.folder_id ?? null
}

export function notifyDocumentPipelineChanged(input: NotifyDocumentPipelineChangedInput): void {
  const payload: DocumentPipelineChangedPayload = {
    documentId: input.documentId,
    folderId: input.folderId ?? lookupFolderId(input.documentId),
    index: input.index,
    wiki: input.wiki,
    thumbnail: input.thumbnail,
  }
  broadcastToRenderers(IPC_CHANNELS.knowledgeDocumentPipelineChanged, payload)
}
