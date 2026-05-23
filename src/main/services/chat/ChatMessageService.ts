import { randomUUID } from 'node:crypto'
import type { ChatMessage, ChatMessagePart, ChatMessageRole, ChatMessageStatus } from '@/shared/ipc'
import { getDatabase } from '../database'
import { getLogger } from '../logging/LoggerService'
import { getNoteTitle } from '../notes/NoteService'

type ChatMessageRow = {
  id: string
  session_id: string
  role: ChatMessageRole
  parts_json: string
  status: ChatMessageStatus
  provider_message_id: string | null
  error_code: string | null
  error_message: string | null
  created_at: number
  updated_at: number
}

const logger = getLogger('chat.message')

function parseToolInput(input?: string): Record<string, unknown> | null {
  if (!input) return null
  try {
    const parsed = JSON.parse(input) as unknown
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? parsed as Record<string, unknown>
      : null
  } catch {
    return null
  }
}

function pickString(input: Record<string, unknown> | null, key: string): string | undefined {
  const value = input?.[key]
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

function lookupNoteTitle(noteId: string | undefined): string | undefined {
  if (!noteId) return undefined
  try {
    return getNoteTitle(noteId) ?? undefined
  } catch {
    return undefined
  }
}

function normalizeToolPartForRead(part: ChatMessagePart): ChatMessagePart {
  if (part.type !== 'tool' || part.toolName !== 'note_read') return part
  const input = parseToolInput(part.input)
  const noteId = pickString(input, 'noteId')
  const title = lookupNoteTitle(noteId)
  if (!noteId || !title) return part
  const currentTitle = part.display?.title ?? ''
  if (currentTitle && currentTitle !== `读取笔记 ${noteId}` && currentTitle !== `读取笔记：${noteId}`) {
    return part
  }
  return {
    ...part,
    display: {
      ...part.display,
      title: `读取笔记：${title}`,
    },
  }
}

function parseParts(partsJson: string): ChatMessagePart[] {
  try {
    const parsed = JSON.parse(partsJson)
    return Array.isArray(parsed)
      ? (parsed as ChatMessagePart[]).map(normalizeToolPartForRead)
      : []
  } catch (error) {
    logger.warn({
      error: error instanceof Error ? error.message : String(error),
      partsJsonPreview: partsJson.slice(0, 200),
    }, 'failed to parse message parts json')
    return []
  }
}

function toMessage(row: ChatMessageRow): ChatMessage {
  return {
    id: row.id,
    sessionId: row.session_id,
    role: row.role,
    parts: parseParts(row.parts_json),
    status: row.status,
    providerMessageId: row.provider_message_id,
    errorCode: row.error_code,
    errorMessage: row.error_message,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

function stringifyParts(parts: ChatMessagePart[]): string {
  return JSON.stringify(parts)
}

export class ChatMessageService {
  listMessages(sessionId: string): ChatMessage[] {
    const db = getDatabase()
    const rows = db.prepare(`
      SELECT *
      FROM chat_messages
      WHERE session_id = ?
      ORDER BY created_at ASC
    `).all(sessionId) as ChatMessageRow[]

    return rows.map(toMessage)
  }

  getMessage(messageId: string): ChatMessage | null {
    const db = getDatabase()
    const row = db.prepare(`
      SELECT *
      FROM chat_messages
      WHERE id = ?
      LIMIT 1
    `).get(messageId) as ChatMessageRow | undefined

    return row ? toMessage(row) : null
  }

  createMessage(input: {
    sessionId: string
    role: ChatMessageRole
    parts: ChatMessagePart[]
    status?: ChatMessageStatus
    providerMessageId?: string | null
  }): ChatMessage {
    const now = Date.now()
    const status = input.status ?? 'done'
    const message: ChatMessage = {
      id: randomUUID(),
      sessionId: input.sessionId,
      role: input.role,
      parts: input.parts,
      status,
      providerMessageId: input.providerMessageId ?? null,
      errorCode: null,
      errorMessage: null,
      createdAt: now,
      updatedAt: now,
    }

    const db = getDatabase()
    db.prepare(`
      INSERT INTO chat_messages (
        id, session_id, role, parts_json, status, provider_message_id, error_code, error_message, created_at, updated_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      message.id,
      message.sessionId,
      message.role,
      stringifyParts(message.parts),
      message.status,
      message.providerMessageId,
      message.errorCode,
      message.errorMessage,
      message.createdAt,
      message.updatedAt,
    )

    return message
  }

  updateMessageParts(messageId: string, parts: ChatMessagePart[], status?: ChatMessageStatus): ChatMessage | null {
    const existing = this.getMessage(messageId)
    if (!existing) return null

    const updatedAt = Date.now()
    const nextStatus = status ?? existing.status
    const db = getDatabase()
    db.prepare(`
      UPDATE chat_messages
      SET parts_json = ?, status = ?, updated_at = ?, error_code = NULL, error_message = NULL
      WHERE id = ?
    `).run(stringifyParts(parts), nextStatus, updatedAt, messageId)

    return {
      ...existing,
      parts,
      status: nextStatus,
      errorCode: null,
      errorMessage: null,
      updatedAt,
    }
  }

  appendTextDelta(messageId: string, delta: string, partType: 'text' | 'thinking' = 'text'): ChatMessage | null {
    const existing = this.getMessage(messageId)
    if (!existing || !delta) return existing

    const parts = [...existing.parts]

    if (partType === 'thinking' && parts.length === 1 && parts[0]?.type === 'text' && parts[0].text === '') {
      parts[0] = { type: 'thinking', text: delta } as ChatMessagePart
      return this.updateMessageParts(messageId, parts, 'streaming')
    }

    const last = parts[parts.length - 1]

    if (last && last.type === partType) {
      const currentText = 'text' in last ? last.text : ''
      parts[parts.length - 1] = {
        ...last,
        text: `${currentText}${delta}`,
      }
    } else {
      parts.push({ type: partType, text: delta } as ChatMessagePart)
    }

    return this.updateMessageParts(messageId, parts, 'streaming')
  }

  markDone(messageId: string): ChatMessage | null {
    const existing = this.getMessage(messageId)
    if (!existing) return null
    return this.updateMessageParts(messageId, existing.parts, 'done')
  }

  markCancelled(messageId: string): ChatMessage | null {
    const existing = this.getMessage(messageId)
    if (!existing) return null

    const updatedAt = Date.now()
    const db = getDatabase()
    db.prepare(`
      UPDATE chat_messages
      SET status = ?, updated_at = ?
      WHERE id = ?
    `).run('cancelled', updatedAt, messageId)

    return {
      ...existing,
      status: 'cancelled',
      updatedAt,
    }
  }

  markError(messageId: string, code: string, message: string): ChatMessage | null {
    const existing = this.getMessage(messageId)
    if (!existing) return null

    const updatedAt = Date.now()
    const db = getDatabase()

    // Append an error part so the UI can render it in the message bubble
    const parts = [...existing.parts, { type: 'error', message } as ChatMessagePart]

    db.prepare(`
      UPDATE chat_messages
      SET parts_json = ?, status = ?, error_code = ?, error_message = ?, updated_at = ?
      WHERE id = ?
    `).run(stringifyParts(parts), 'error', code, message, updatedAt, messageId)

    return {
      ...existing,
      parts,
      status: 'error',
      errorCode: code,
      errorMessage: message,
      updatedAt,
    }
  }
}
