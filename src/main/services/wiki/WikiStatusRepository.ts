import type { DocumentWikiStatus } from '@/shared/ipc'
import { getDatabase } from '../database'
import { notifyDocumentPipelineChanged } from '../knowledge/DocumentPipelineService'

interface WikiSourceStatusRow {
  source_id: string
  status: DocumentWikiStatus['status']
  error_code: string | null
  error_message: string | null
  updated_at: number
}

function rowToStatus(row: WikiSourceStatusRow): DocumentWikiStatus {
  return {
    documentId: row.source_id,
    status: row.status,
    errorCode: row.error_code,
    errorMessage: row.error_message,
    updatedAt: row.updated_at,
  }
}

function lookupFolderId(documentId: string): string | null {
  const db = getDatabase()
  const row = db.prepare('SELECT folder_id FROM documents WHERE id = ? LIMIT 1').get(documentId) as
    | { folder_id: string }
    | undefined
  return row?.folder_id ?? null
}

function notifyDocumentWikiStatusChanged(status: DocumentWikiStatus, folderId: string | null): void {
  notifyDocumentPipelineChanged({
    documentId: status.documentId,
    folderId,
    wiki: status,
  })
}

export class WikiStatusRepository {
  getStatus(documentId: string): DocumentWikiStatus | null {
    const db = getDatabase()
    const row = db.prepare(`
      SELECT source_id, status, error_code, error_message, updated_at
      FROM wiki_source_status
      WHERE source_id = ?
      LIMIT 1
    `).get(documentId) as WikiSourceStatusRow | undefined

    return row ? rowToStatus(row) : null
  }

  getStatusesByDocumentIds(documentIds: string[]): Record<string, DocumentWikiStatus | null> {
    const out: Record<string, DocumentWikiStatus | null> = {}
    if (documentIds.length === 0) return out

    for (const id of documentIds) {
      out[id] = null
    }

    const db = getDatabase()
    const placeholders = documentIds.map(() => '?').join(',')
    const rows = db.prepare(`
      SELECT source_id, status, error_code, error_message, updated_at
      FROM wiki_source_status
      WHERE source_id IN (${placeholders})
    `).all(...documentIds) as WikiSourceStatusRow[]

    for (const row of rows) {
      out[row.source_id] = rowToStatus(row)
    }

    return out
  }

  setStatus(
    documentId: string,
    patch: {
      status: DocumentWikiStatus['status']
      errorCode?: string | null
      errorMessage?: string | null
      folderId?: string | null
    },
  ): DocumentWikiStatus {
    const db = getDatabase()
    const now = Date.now()

    const isFailed = patch.status === 'failed'
    const next: DocumentWikiStatus = {
      documentId,
      status: patch.status,
      errorCode: isFailed ? (patch.errorCode ?? null) : null,
      errorMessage: isFailed ? (patch.errorMessage ?? null) : null,
      updatedAt: now,
    }

    db.prepare(`
      INSERT INTO wiki_source_status (source_id, status, error_code, error_message, updated_at)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(source_id) DO UPDATE SET
        status = excluded.status,
        error_code = excluded.error_code,
        error_message = excluded.error_message,
        updated_at = excluded.updated_at
    `).run(
      documentId,
      next.status,
      next.errorCode ?? null,
      next.errorMessage ?? null,
      next.updatedAt,
    )

    const folderId = patch.folderId !== undefined ? patch.folderId : lookupFolderId(documentId)
    notifyDocumentWikiStatusChanged(next, folderId)
    return next
  }

  deleteStatus(documentId: string): void {
    const db = getDatabase()
    db.prepare('DELETE FROM wiki_source_status WHERE source_id = ?').run(documentId)
  }
}

let repository: WikiStatusRepository | null = null

export function getWikiStatusRepository(): WikiStatusRepository {
  if (!repository) {
    repository = new WikiStatusRepository()
  }
  return repository
}
