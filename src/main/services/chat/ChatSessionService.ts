import { randomUUID } from 'node:crypto'
import type { ChatSession, ChatSessionTitleSource } from '@/shared/ipc'
import { getDatabase } from '../database'

type ChatSessionRow = {
  id: string
  title: string
  title_source: ChatSessionTitleSource
  created_at: number
  updated_at: number
  last_message_at: number
  archived_at: number | null
}

function toSession(row: ChatSessionRow): ChatSession {
  return {
    id: row.id,
    title: row.title,
    titleSource: row.title_source,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    lastMessageAt: row.last_message_at,
    archivedAt: row.archived_at,
  }
}

export class ChatSessionService {
  listSessions(): ChatSession[] {
    const db = getDatabase()
    const rows = db.prepare(`
      SELECT *
      FROM chat_sessions
      WHERE archived_at IS NULL
      ORDER BY last_message_at DESC, updated_at DESC
    `).all() as ChatSessionRow[]

    return rows.map(toSession)
  }

  getSession(sessionId: string): ChatSession | null {
    const db = getDatabase()
    const row = db.prepare(`
      SELECT *
      FROM chat_sessions
      WHERE id = ? AND archived_at IS NULL
      LIMIT 1
    `).get(sessionId) as ChatSessionRow | undefined

    return row ? toSession(row) : null
  }

  createSession(input?: { title?: string; titleSource?: ChatSessionTitleSource }): ChatSession {
    const db = getDatabase()
    const now = Date.now()
    const title = input?.title?.trim() || '新对话'
    const titleSource: ChatSessionTitleSource = input?.titleSource ?? 'auto'
    const session: ChatSession = {
      id: randomUUID(),
      title,
      titleSource,
      createdAt: now,
      updatedAt: now,
      lastMessageAt: now,
      archivedAt: null,
    }

    db.prepare(`
      INSERT INTO chat_sessions (id, title, title_source, created_at, updated_at, last_message_at, archived_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(
      session.id,
      session.title,
      session.titleSource,
      session.createdAt,
      session.updatedAt,
      session.lastMessageAt,
      session.archivedAt,
    )

    return session
  }

  renameSession(sessionId: string, title: string): ChatSession | null {
    const nextTitle = title.trim()
    if (!nextTitle) return null

    const existing = this.getSession(sessionId)
    if (!existing) return null

    const updatedAt = Date.now()
    const db = getDatabase()
    db.prepare(`
      UPDATE chat_sessions
      SET title = ?, title_source = ?, updated_at = ?
      WHERE id = ?
    `).run(nextTitle, 'manual', updatedAt, sessionId)

    return {
      ...existing,
      title: nextTitle,
      titleSource: 'manual',
      updatedAt,
    }
  }

  deleteSession(sessionId: string): boolean {
    const db = getDatabase()
    const result = db.prepare(`
      DELETE FROM chat_sessions
      WHERE id = ?
    `).run(sessionId)

    return result.changes > 0
  }

  touchSession(sessionId: string, timestamp = Date.now()): void {
    const db = getDatabase()
    db.prepare(`
      UPDATE chat_sessions
      SET updated_at = ?, last_message_at = ?
      WHERE id = ?
    `).run(timestamp, timestamp, sessionId)
  }
}
