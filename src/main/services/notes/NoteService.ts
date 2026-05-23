import { randomUUID } from 'node:crypto'
import { normalizeNoteContent } from '@/shared/editor/config'
import type { CreateNoteInput, Note, UpdateNoteInput } from '@/shared/ipc'
import { getDatabase } from '../database/DatabaseService'
import { getLogger } from '../logging/LoggerService'

export type { CreateNoteInput, Note, UpdateNoteInput } from '@/shared/ipc'

const logger = getLogger('notes')

function normalizeNoteForRead(note: Note): Note {
  try {
    const normalizedContent = normalizeNoteContent(note.content)
    if (normalizedContent !== note.content) {
      logger.debug({ id: note.id, lenBefore: note.content.length, lenAfter: normalizedContent.length }, 'normalizeNoteForRead migrated content')
    }
    return normalizedContent === note.content ? note : { ...note, content: normalizedContent }
  } catch (error) {
    logger.warn({ id: note.id, err: error }, 'normalizeNoteForRead failed, returning raw')
    return note
  }
}

/**
 * List all notes, ordered by updated_at DESC
 */
export function listNotes(): Note[] {
  const db = getDatabase()
  const stmt = db.prepare(`
    SELECT * FROM notes
    ORDER BY updated_at DESC
  `)
  const rows = stmt.all() as Note[]
  logger.debug({ count: rows.length }, 'listNotes')
  return rows.map(normalizeNoteForRead)
}

/**
 * Get a single note by ID
 */
export function getNote(id: string): Note | null {
  const db = getDatabase()
  const stmt = db.prepare('SELECT * FROM notes WHERE id = ?')
  const note = (stmt.get(id) as Note) || null
  if (!note) {
    logger.debug({ id }, 'getNote not found')
    return null
  }
  logger.debug({ id, contentLen: note.content?.length ?? 0 }, 'getNote')
  return normalizeNoteForRead(note)
}

export function getNoteTitle(id: string): string | null {
  const db = getDatabase()
  const stmt = db.prepare('SELECT title FROM notes WHERE id = ?')
  const row = stmt.get(id) as { title?: string } | undefined
  return typeof row?.title === 'string' && row.title.trim() ? row.title : null
}

/**
 * Create a new note
 */
export function createNote(input: CreateNoteInput): Note {
  const db = getDatabase()
  const now = Date.now()
  const note: Note = {
    id: randomUUID(),
    title: input.title,
    content: normalizeNoteContent(input.content),
    source_document_id: input.source_document_id || null,
    created_at: now,
    updated_at: now
  }

  const stmt = db.prepare(`
    INSERT INTO notes (id, title, content, source_document_id, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `)
  stmt.run(note.id, note.title, note.content, note.source_document_id, note.created_at, note.updated_at)

  logger.info({ id: note.id, title: note.title, contentLen: note.content.length, sourceDocId: note.source_document_id }, 'createNote')
  return note
}

/**
 * Update an existing note
 */
export function updateNote(id: string, input: UpdateNoteInput): Note | null {
  const db = getDatabase()
  const existing = getNote(id)
  if (!existing) {
    logger.warn({ id }, 'updateNote target not found')
    return null
  }

  const updated: Note = {
    ...existing,
    title: input.title !== undefined ? input.title : existing.title,
    content: input.content !== undefined ? normalizeNoteContent(input.content) : existing.content,
    updated_at: Date.now()
  }

  const stmt = db.prepare(`
    UPDATE notes
    SET title = ?, content = ?, updated_at = ?
    WHERE id = ?
  `)
  stmt.run(updated.title, updated.content, updated.updated_at, id)

  logger.debug({ id, titleChanged: input.title !== undefined, contentChanged: input.content !== undefined, contentLen: updated.content.length }, 'updateNote')
  return updated
}

/**
 * Delete a note by ID
 */
export function deleteNote(id: string): boolean {
  const db = getDatabase()
  const stmt = db.prepare('DELETE FROM notes WHERE id = ?')
  const result = stmt.run(id)
  logger.info({ id, deleted: result.changes > 0 }, 'deleteNote')
  return result.changes > 0
}

/**
 * Create a note linked to a knowledge base document
 */
export function createNoteFromDocument(documentId: string, title: string): Note {
  return createNote({
    title,
    source_document_id: documentId
  })
}

/**
 * Get all notes linked to a specific document
 */
export function getNotesForDocument(documentId: string): Note[] {
  const db = getDatabase()
  const stmt = db.prepare(`
    SELECT * FROM notes
    WHERE source_document_id = ?
    ORDER BY updated_at DESC
  `)
  const rows = stmt.all(documentId) as Note[]
  logger.debug({ documentId, count: rows.length }, 'getNotesForDocument')
  return rows.map(normalizeNoteForRead)
}
