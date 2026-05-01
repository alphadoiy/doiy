import type { DocumentIndexStatus } from '@/shared/ipc'
import { IPC_CHANNELS } from '../../ipc/channels'
import { getDatabase } from '../database'
import { broadcastToRenderers } from '../ipc-broadcast'
import { getLogger } from '../logging/LoggerService'
import type { ChunkRecord, RetrievalChunk } from './types'

interface ChunkRow {
  id: string
  document_id: string
  chunk_index: number
  chunk_identity: string
  region_type: 'page' | 'section'
  region_key: string
  region_hash: string
  content: string
  content_hash: string
  token_count: number | null
  char_count: number
  start_offset: number
  end_offset: number
  offset_scope: 'document' | 'region'
  page: number | null
  paragraph: number | null
  section_title: string | null
  document_name: string | null
  created_at: number
  updated_at: number
}

interface EmbeddingRow {
  chunk_id: string
  model_name: string
  dimensions: number
  vector_json: string
  created_at: number
}

interface DocumentIndexStatusRow {
  document_id: string
  status: DocumentIndexStatus['status']
  content_version: string | null
  indexed_version: string | null
  active_job_id: string | null
  last_indexed_at: number | null
  chunk_count: number
  error_message: string | null
  updated_at: number
}

const logger = getLogger('retrieval.repo')

function rowToStatus(row: DocumentIndexStatusRow): DocumentIndexStatus {
  return {
    documentId: row.document_id,
    status: row.status,
    chunkCount: row.chunk_count,
    contentVersion: row.content_version ?? undefined,
    indexedVersion: row.indexed_version ?? undefined,
    activeJobId: row.active_job_id,
    lastIndexedAt: row.last_indexed_at,
    errorMessage: row.error_message,
    updatedAt: row.updated_at,
  }
}

function notifyDocumentIndexStatusChanged(status: DocumentIndexStatus): void {
  const db = getDatabase()
  const row = db.prepare('SELECT folder_id FROM documents WHERE id = ? LIMIT 1').get(status.documentId) as
    | { folder_id: string }
    | undefined

  broadcastToRenderers(IPC_CHANNELS.knowledgeDocumentIndexStatusChanged, {
    documentId: status.documentId,
    folderId: row?.folder_id ?? null,
    status,
  })
}

function parseVector(row: EmbeddingRow & { document_id: string }): number[] {
  try {
    const parsed = JSON.parse(row.vector_json)
    return Array.isArray(parsed) ? (parsed as number[]) : []
  } catch (error) {
    logger.warn({
      chunkId: row.chunk_id,
      documentId: row.document_id,
      error: error instanceof Error ? error.message : String(error),
    }, 'failed to parse embedding vector json')
    return []
  }
}

function toChunkRecord(row: ChunkRow): ChunkRecord {
  return {
    id: row.id,
    documentId: row.document_id,
    documentName: row.document_name ?? '文档片段',
    chunkIndex: row.chunk_index,
    chunkIdentity: row.chunk_identity,
    regionType: row.region_type,
    regionKey: row.region_key,
    regionHash: row.region_hash,
    content: row.content,
    contentHash: row.content_hash,
    tokenCount: row.token_count ?? 0,
    charCount: row.char_count,
    startOffset: row.start_offset,
    endOffset: row.end_offset,
    offsetScope: row.offset_scope ?? 'document',
    page: row.page ?? undefined,
    paragraph: row.paragraph ?? undefined,
    sectionTitle: row.section_title ?? undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

export class RetrievalRepository {
  upsertIndexStatus(input: Omit<DocumentIndexStatus, 'documentId'> & { documentId: string }): DocumentIndexStatus {
    const db = getDatabase()
    db.prepare(`
      INSERT INTO document_index_status (
        document_id, status, content_version, indexed_version, active_job_id,
        last_indexed_at, chunk_count, error_message, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(document_id) DO UPDATE SET
        status = excluded.status,
        content_version = excluded.content_version,
        indexed_version = excluded.indexed_version,
        active_job_id = excluded.active_job_id,
        last_indexed_at = excluded.last_indexed_at,
        chunk_count = excluded.chunk_count,
        error_message = excluded.error_message,
        updated_at = excluded.updated_at
    `).run(
      input.documentId,
      input.status,
      input.contentVersion ?? null,
      input.indexedVersion ?? null,
      input.activeJobId ?? null,
      input.lastIndexedAt ?? null,
      input.chunkCount,
      input.errorMessage ?? null,
      input.updatedAt,
    )

    const nextStatus = this.getIndexStatus(input.documentId) as DocumentIndexStatus
    notifyDocumentIndexStatusChanged(nextStatus)
    return nextStatus
  }

  getIndexStatus(documentId: string): DocumentIndexStatus | null {
    const db = getDatabase()
    const row = db.prepare(`
      SELECT document_id, status, content_version, indexed_version, active_job_id,
             last_indexed_at, chunk_count, error_message, updated_at
      FROM document_index_status
      WHERE document_id = ?
      LIMIT 1
    `).get(documentId) as DocumentIndexStatusRow | undefined

    return row ? rowToStatus(row) : null
  }

  getIndexStatusesForDocumentIds(documentIds: string[]): Record<string, DocumentIndexStatus | null> {
    const out: Record<string, DocumentIndexStatus | null> = {}
    if (documentIds.length === 0) return out

    for (const id of documentIds) {
      out[id] = null
    }

    const db = getDatabase()
    const placeholders = documentIds.map(() => '?').join(',')
    const rows = db.prepare(`
      SELECT document_id, status, content_version, indexed_version, active_job_id,
             last_indexed_at, chunk_count, error_message, updated_at
      FROM document_index_status
      WHERE document_id IN (${placeholders})
    `).all(...documentIds) as DocumentIndexStatusRow[]

    for (const row of rows) {
      out[row.document_id] = rowToStatus(row)
    }

    return out
  }

  listStatusesNeedingRecovery(): DocumentIndexStatus[] {
    const db = getDatabase()
    const rows = db.prepare(`
      SELECT document_id, status, content_version, indexed_version, active_job_id,
             last_indexed_at, chunk_count, error_message, updated_at
      FROM document_index_status
      WHERE status IN ('pending', 'stale', 'indexing')
         OR (content_version IS NOT NULL AND indexed_version IS NOT NULL AND content_version != indexed_version)
      ORDER BY updated_at ASC
    `).all() as DocumentIndexStatusRow[]

    return rows.map(rowToStatus)
  }

  listDocumentChunkEmbeddings(documentId: string): Array<ChunkRecord & { modelName: string; dimensions: number; vector: number[] }> {
    const db = getDatabase()
    const rows = db.prepare(`
      SELECT c.id, c.document_id, c.chunk_index, c.chunk_identity, c.region_type, c.region_key, c.region_hash,
             c.content, c.content_hash, c.token_count, c.char_count, c.start_offset, c.end_offset, c.offset_scope,
             c.page, c.paragraph, c.section_title,
             c.document_name, c.created_at, c.updated_at,
             e.chunk_id, e.model_name, e.dimensions, e.vector_json, e.created_at AS embedding_created_at
      FROM chunks c
      LEFT JOIN embeddings e ON e.chunk_id = c.id
      WHERE c.document_id = ?
      ORDER BY c.chunk_index ASC
    `).all(documentId) as Array<ChunkRow & Partial<EmbeddingRow> & { embedding_created_at: number | null }>

    return rows.map((row) => ({
      ...toChunkRecord(row),
      modelName: row.model_name ?? '',
      dimensions: row.dimensions ?? 0,
      vector: row.vector_json ? parseVector(row as ChunkRow & EmbeddingRow) : [],
    }))
  }

  replaceDocumentIndex(
    documentId: string,
    chunks: RetrievalChunk[],
    embeddings: Array<{ chunkId: string; modelName: string; vector: number[] }>,
  ): void {
    const db = getDatabase()
    const now = Date.now()

    const deleteEmbeddings = db.prepare('DELETE FROM embeddings WHERE chunk_id IN (SELECT id FROM chunks WHERE document_id = ?)')
    const deleteFts = db.prepare('DELETE FROM chunks_fts WHERE document_id = ?')
    const deleteChunks = db.prepare('DELETE FROM chunks WHERE document_id = ?')

    const insertChunk = db.prepare(`
      INSERT INTO chunks (
        id, document_id, chunk_index, chunk_identity, region_type, region_key, region_hash,
        content, content_hash, token_count, char_count, start_offset, end_offset, offset_scope, page, paragraph, section_title,
        document_name, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)

    const insertEmbedding = db.prepare(`
      INSERT INTO embeddings (chunk_id, model_name, dimensions, vector_json, created_at)
      VALUES (?, ?, ?, ?, ?)
    `)

    const insertFts = db.prepare(`
      INSERT INTO chunks_fts (chunk_id, document_id, content, section_title)
      VALUES (?, ?, ?, ?)
    `)

    const tx = db.transaction(() => {
      deleteEmbeddings.run(documentId)
      deleteFts.run(documentId)
      deleteChunks.run(documentId)

      for (const chunk of chunks) {
        insertChunk.run(
          chunk.id,
          chunk.documentId,
          chunk.chunkIndex,
          chunk.chunkIdentity,
          chunk.regionType,
          chunk.regionKey,
          chunk.regionHash,
          chunk.content,
          chunk.contentHash,
          chunk.tokenCount,
          chunk.charCount,
          chunk.startOffset,
          chunk.endOffset,
          chunk.offsetScope,
          chunk.page ?? null,
          chunk.paragraph ?? null,
          chunk.sectionTitle ?? null,
          chunk.documentName,
          now,
          now,
        )

        insertFts.run(
          chunk.id,
          chunk.documentId,
          chunk.content,
          chunk.sectionTitle ?? '',
        )
      }

      for (const embedding of embeddings) {
        insertEmbedding.run(
          embedding.chunkId,
          embedding.modelName,
          embedding.vector.length,
          JSON.stringify(embedding.vector),
          now,
        )
      }
    })

    tx()
  }

  listChunkEmbeddings(documentIds?: string[]): Array<ChunkRecord & { vector: number[] }> {
    const db = getDatabase()
    const args: unknown[] = []
    let whereClause = ''

    if (documentIds && documentIds.length > 0) {
      const placeholders = documentIds.map(() => '?').join(', ')
      whereClause = `WHERE c.document_id IN (${placeholders})`
      args.push(...documentIds)
    }

    const rows = db.prepare(`
      SELECT c.id, c.document_id, c.chunk_index, c.chunk_identity, c.region_type, c.region_key, c.region_hash,
             c.content, c.content_hash, c.token_count, c.char_count, c.start_offset, c.end_offset, c.offset_scope,
             c.page, c.paragraph, c.section_title,
             c.document_name, c.created_at, c.updated_at,
             e.chunk_id, e.model_name, e.dimensions, e.vector_json, e.created_at AS embedding_created_at
      FROM chunks c
      INNER JOIN embeddings e ON e.chunk_id = c.id
      INNER JOIN document_index_status s ON s.document_id = c.document_id
      ${whereClause ? `${whereClause} AND s.status = 'ready'` : `WHERE s.status = 'ready'`}
    `).all(...args) as Array<ChunkRow & EmbeddingRow & { embedding_created_at: number }>

    return rows.map((row) => ({
      ...toChunkRecord(row),
      vector: parseVector(row),
    }))
  }

  searchFtsChunks(query: string, documentIds: string[] | undefined, topK: number): Array<ChunkRecord & { ftsScore: number }> {
    if (!query.trim()) return []

    const db = getDatabase()
    const args: unknown[] = [query]
    let docFilter = ''

    if (documentIds && documentIds.length > 0) {
      const placeholders = documentIds.map(() => '?').join(', ')
      docFilter = `AND c.document_id IN (${placeholders})`
      args.push(...documentIds)
    }

    args.push(topK)

    try {
      const rows = db.prepare(`
        SELECT c.id, c.document_id, c.chunk_index, c.chunk_identity, c.region_type, c.region_key, c.region_hash,
               c.content, c.content_hash, c.token_count, c.char_count, c.start_offset, c.end_offset, c.offset_scope,
               c.page, c.paragraph, c.section_title,
               c.document_name, c.created_at, c.updated_at,
               bm25(chunks_fts) AS bm25_score
        FROM chunks_fts
        INNER JOIN chunks c ON c.id = chunks_fts.chunk_id
        INNER JOIN document_index_status s ON s.document_id = c.document_id
        WHERE chunks_fts MATCH ?
          AND s.status = 'ready'
          ${docFilter}
        ORDER BY bm25_score ASC
        LIMIT ?
      `).all(...args) as Array<ChunkRow & { bm25_score: number }>

      return rows.map((row) => ({
        ...toChunkRecord(row),
        ftsScore: Number.isFinite(row.bm25_score) ? row.bm25_score : 0,
      }))
    } catch (error) {
      logger.warn({
        queryPreview: query.slice(0, 200),
        error: error instanceof Error ? error.message : String(error),
      }, 'fts query failed')
      return []
    }
  }

  deleteDocumentArtifacts(documentId: string): void {
    const db = getDatabase()
    db.prepare('DELETE FROM embeddings WHERE chunk_id IN (SELECT id FROM chunks WHERE document_id = ?)').run(documentId)
    db.prepare('DELETE FROM chunks_fts WHERE document_id = ?').run(documentId)
    db.prepare('DELETE FROM chunks WHERE document_id = ?').run(documentId)
    db.prepare('DELETE FROM document_index_status WHERE document_id = ?').run(documentId)
    db.prepare('DELETE FROM citations WHERE document_id = ?').run(documentId)
  }
}
