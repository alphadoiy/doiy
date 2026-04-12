import { randomUUID } from 'node:crypto'
import type {
  AddAnnotationCommentInput,
  AnchorPayloadV1,
  Annotation,
  AnnotationComment,
  AnnotationThread,
  CreateAnnotationFromSelectionInput,
  ReanchorNoteInput,
  ReanchorSummary,
  UpdateAnnotationStatusInput,
} from '@/shared/ipc'
import { getDatabase } from '../database/DatabaseService'
import { getNote } from '../notes/NoteService'
import type { AnnotationCommentRow, AnnotationEventType, AnnotationRow } from './types'

export class AnnotationServiceError extends Error {
  constructor(
    public readonly code: string,
    message: string,
  ) {
    super(message)
    this.name = 'AnnotationServiceError'
  }
}

function assertNoteExists(noteId: string): void {
  if (!getNote(noteId)) {
    throw new AnnotationServiceError('NOTE_NOT_FOUND', 'Note not found.')
  }
}

function parseAnchorPayload(raw: string): AnchorPayloadV1 {
  return JSON.parse(raw) as AnchorPayloadV1
}

function mapAnnotation(row: AnnotationRow): Annotation {
  return {
    id: row.id,
    noteId: row.note_id,
    status: row.status,
    anchorVersion: row.anchor_version,
    anchor: parseAnchorPayload(row.anchor_payload_json),
    confidence: row.confidence,
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    resolvedAt: row.resolved_at,
  }
}

function mapComment(row: AnnotationCommentRow): AnnotationComment {
  return {
    id: row.id,
    annotationId: row.annotation_id,
    body: row.body,
    authorId: row.author_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at,
  }
}

function getAnnotationRow(annotationId: string): AnnotationRow | null {
  const db = getDatabase()
  const row = db.prepare('SELECT * FROM annotations WHERE id = ?').get(annotationId) as AnnotationRow | undefined
  return row ?? null
}

function getAnnotationThread(annotationId: string): AnnotationThread | null {
  const db = getDatabase()
  const annotationRow = getAnnotationRow(annotationId)
  if (!annotationRow) {
    return null
  }

  const commentRows = db.prepare(
    `SELECT * FROM annotation_comments
     WHERE annotation_id = ? AND deleted_at IS NULL
     ORDER BY created_at ASC`
  ).all(annotationId) as AnnotationCommentRow[]

  return {
    annotation: mapAnnotation(annotationRow),
    comments: commentRows.map(mapComment),
  }
}

function touchAnnotation(annotationId: string, updatedAt: number): void {
  const db = getDatabase()
  db.prepare('UPDATE annotations SET updated_at = ? WHERE id = ?').run(updatedAt, annotationId)
}

function assertAnnotationExists(annotationId: string): AnnotationRow {
  const annotation = getAnnotationRow(annotationId)
  if (!annotation) {
    throw new AnnotationServiceError('ANNOTATION_NOT_FOUND', 'Annotation not found.')
  }
  return annotation
}

function normalizeCommentBody(body: string): string {
  const normalized = body.trim()
  if (!normalized) {
    throw new AnnotationServiceError('EMPTY_COMMENT', 'Comment body cannot be empty.')
  }
  return normalized
}

export function appendEvent(
  annotationId: string,
  eventType: AnnotationEventType,
  payload?: Record<string, unknown>,
  actor = 'user'
): void {
  const db = getDatabase()
  db.prepare(
    `INSERT INTO annotation_events (
      id,
      annotation_id,
      event_type,
      event_payload_json,
      actor,
      created_at
    ) VALUES (?, ?, ?, ?, ?, ?)`
  ).run(
    randomUUID(),
    annotationId,
    eventType,
    payload ? JSON.stringify(payload) : null,
    actor,
    Date.now(),
  )
}

export function listForNote(noteId: string): AnnotationThread[] {
  assertNoteExists(noteId)

  const db = getDatabase()
  const annotationRows = db.prepare(
    `SELECT * FROM annotations
     WHERE note_id = ?
     ORDER BY updated_at DESC`
  ).all(noteId) as AnnotationRow[]

  if (annotationRows.length === 0) {
    return []
  }

  const annotationIds = annotationRows.map((row) => row.id)
  const placeholders = annotationIds.map(() => '?').join(', ')
  const commentRows = db.prepare(
    `SELECT * FROM annotation_comments
     WHERE annotation_id IN (${placeholders}) AND deleted_at IS NULL
     ORDER BY created_at ASC`
  ).all(...annotationIds) as AnnotationCommentRow[]

  const commentsByAnnotationId = new Map<string, AnnotationComment[]>()
  for (const row of commentRows) {
    const comments = commentsByAnnotationId.get(row.annotation_id) ?? []
    comments.push(mapComment(row))
    commentsByAnnotationId.set(row.annotation_id, comments)
  }

  return annotationRows.map((row) => ({
    annotation: mapAnnotation(row),
    comments: commentsByAnnotationId.get(row.id) ?? [],
  }))
}

export function createFromSelection(input: CreateAnnotationFromSelectionInput): AnnotationThread {
  assertNoteExists(input.noteId)

  const db = getDatabase()
  const now = Date.now()
  const annotationId = randomUUID()
  const commentBody = input.draftComment === undefined ? null : normalizeCommentBody(input.draftComment)

  db.transaction(() => {
    db.prepare(
      `INSERT INTO annotations (
        id,
        note_id,
        status,
        anchor_version,
        anchor_payload_json,
        confidence,
        created_by,
        created_at,
        updated_at,
        resolved_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      annotationId,
      input.noteId,
      'attached',
      input.anchor.version,
      JSON.stringify(input.anchor),
      null,
      'user',
      now,
      now,
      null,
    )

    appendEvent(annotationId, 'created', {
      status: 'attached',
      anchorVersion: input.anchor.version,
    })

    if (commentBody !== null) {
      const commentId = randomUUID()
      db.prepare(
        `INSERT INTO annotation_comments (
          id,
          annotation_id,
          body,
          author_id,
          created_at,
          updated_at,
          deleted_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?)`
      ).run(commentId, annotationId, commentBody, 'user', now, now, null)

      appendEvent(annotationId, 'comment_added', { commentId })
    }
  })()

  const thread = getAnnotationThread(annotationId)
  if (!thread) {
    throw new Error('Failed to load created annotation thread.')
  }
  return thread
}

export function addComment(input: AddAnnotationCommentInput): AnnotationComment {
  assertAnnotationExists(input.annotationId)

  const db = getDatabase()
  const now = Date.now()
  const commentId = randomUUID()
  const body = normalizeCommentBody(input.body)

  db.transaction(() => {
    db.prepare(
      `INSERT INTO annotation_comments (
        id,
        annotation_id,
        body,
        author_id,
        created_at,
        updated_at,
        deleted_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(commentId, input.annotationId, body, 'user', now, now, null)

    touchAnnotation(input.annotationId, now)
    appendEvent(input.annotationId, 'comment_added', { commentId })
  })()

  return {
    id: commentId,
    annotationId: input.annotationId,
    body,
    authorId: 'user',
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
  }
}

export function updateStatus(input: UpdateAnnotationStatusInput): AnnotationThread {
  const current = assertAnnotationExists(input.annotationId)
  const db = getDatabase()
  const now = Date.now()
  const resolvedAt = input.status === 'resolved' ? now : null
  const eventType: AnnotationEventType = input.status === 'resolved' ? 'resolved' : 'reopened'

  db.transaction(() => {
    db.prepare(
      `UPDATE annotations
       SET status = ?, updated_at = ?, resolved_at = ?
       WHERE id = ?`
    ).run(input.status, now, resolvedAt, input.annotationId)

    appendEvent(input.annotationId, eventType, {
      from: current.status,
      to: input.status,
    })
  })()

  const thread = getAnnotationThread(input.annotationId)
  if (!thread) {
    throw new Error('Failed to load updated annotation thread.')
  }
  return thread
}

export function deleteComment(input: { annotationId: string; commentId: string }): boolean {
  assertAnnotationExists(input.annotationId)

  const db = getDatabase()
  const existingComment = db.prepare(
    `SELECT * FROM annotation_comments
     WHERE annotation_id = ? AND id = ? AND deleted_at IS NULL`
  ).get(input.annotationId, input.commentId) as AnnotationCommentRow | undefined

  if (!existingComment) {
    return false
  }

  const now = Date.now()
  const result = db.transaction(() => {
    const updateResult = db.prepare(
      `UPDATE annotation_comments
       SET deleted_at = ?, updated_at = ?
       WHERE annotation_id = ? AND id = ? AND deleted_at IS NULL`
    ).run(now, now, input.annotationId, input.commentId)

    if (updateResult.changes > 0) {
      touchAnnotation(input.annotationId, now)
      appendEvent(input.annotationId, 'comment_deleted', { commentId: input.commentId })
      return true
    }

    return false
  })()

  return result
}

export function reanchorNote(input: ReanchorNoteInput): ReanchorSummary {
  assertNoteExists(input.noteId)

  if (input.strategy && input.strategy !== 'runtime-first-v1') {
    throw new AnnotationServiceError('UNSUPPORTED_REANCHOR_STRATEGY', 'Unsupported reanchor strategy.')
  }

  return {
    updated: 0,
    orphaned: 0,
    relocated: 0,
  }
}
