import { randomUUID } from 'node:crypto'
import { createEditor } from 'lexical'
import { $convertFromMarkdownString } from '@lexical/markdown'
import { notesEditorNodes, notesMarkdownTransformers } from '@/shared/editor/config'
import { getDatabase } from '../database/DatabaseService'

export interface Note {
  id: string
  title: string
  content: string
  source_document_id: string | null
  created_at: number
  updated_at: number
}

export interface CreateNoteInput {
  title: string
  content?: string
  source_document_id?: string
}

export interface UpdateNoteInput {
  title?: string
  content?: string
}

let emptyEditorStateJsonCache: string | null = null

function getEmptyEditorStateJson(): string {
  if (emptyEditorStateJsonCache) return emptyEditorStateJsonCache

  const editor = createEditor({
    nodes: notesEditorNodes,
    onError: (error) => {
      throw error
    }
  })

  emptyEditorStateJsonCache = JSON.stringify(editor.getEditorState().toJSON())
  return emptyEditorStateJsonCache
}

function isLexicalEditorStateJson(content: string): boolean {
  try {
    const parsed = JSON.parse(content) as { root?: { type?: string } }
    return parsed.root?.type === 'root'
  } catch {
    return false
  }
}

function markdownToLexicalJson(markdown: string): string {
  const editor = createEditor({
    nodes: notesEditorNodes,
    onError: (error) => {
      throw error
    }
  })

  let serialized = ''
  editor.update(() => {
    $convertFromMarkdownString(markdown, notesMarkdownTransformers)
    serialized = JSON.stringify(editor.getEditorState().toJSON())
  })

  if (!serialized) {
    throw new Error('Failed to convert markdown to Lexical JSON')
  }

  return serialized
}

function normalizeNoteContent(content?: string): string {
  const raw = (content ?? '').trim()
  if (!raw) return getEmptyEditorStateJson()
  if (isLexicalEditorStateJson(raw)) return raw
  return markdownToLexicalJson(raw)
}

function maybeMigrateNoteContent(note: Note): Note {
  const normalizedContent = normalizeNoteContent(note.content)
  if (normalizedContent === note.content) return note

  const db = getDatabase()
  db.prepare('UPDATE notes SET content = ? WHERE id = ?').run(normalizedContent, note.id)
  return {
    ...note,
    content: normalizedContent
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
  return rows.map(maybeMigrateNoteContent)
}

/**
 * Get a single note by ID
 */
export function getNote(id: string): Note | null {
  const db = getDatabase()
  const stmt = db.prepare('SELECT * FROM notes WHERE id = ?')
  const note = (stmt.get(id) as Note) || null
  if (!note) return null
  return maybeMigrateNoteContent(note)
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

  return note
}

/**
 * Update an existing note
 */
export function updateNote(id: string, input: UpdateNoteInput): Note | null {
  const db = getDatabase()
  const existing = getNote(id)
  if (!existing) return null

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

  return updated
}

/**
 * Delete a note by ID
 */
export function deleteNote(id: string): boolean {
  const db = getDatabase()
  const stmt = db.prepare('DELETE FROM notes WHERE id = ?')
  const result = stmt.run(id)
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
  return rows.map(maybeMigrateNoteContent)
}
