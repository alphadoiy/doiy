import { randomUUID } from 'node:crypto'
import { getDatabase } from '../database'

export type ChatOperationType = 'stream' | 'tool_call' | 'approval'

export type ChatOperationStatus =
  | 'running'
  | 'paused'
  | 'succeeded'
  | 'failed'
  | 'cancelled'
  | 'rejected'
  | 'interrupted'

type CreateChatOperationInput = {
  id?: string
  sessionId: string
  streamId?: string
  messageId?: string
  parentId?: string
  turnId?: string
  type: ChatOperationType
  status?: ChatOperationStatus
  title?: string
  context?: unknown
}

type UpdateChatOperationInput = {
  status?: ChatOperationStatus
  title?: string
  context?: unknown
  errorCode?: string
  errorMessage?: string
  finished?: boolean
}

function stringifyContext(context: unknown): string | null {
  if (context === undefined) return null
  try {
    return JSON.stringify(context)
  } catch {
    return JSON.stringify({ unserializable: true })
  }
}

export class ChatOperationService {
  createOperation(input: CreateChatOperationInput): string {
    const db = getDatabase()
    const now = Date.now()
    const id = input.id ?? randomUUID()
    db.prepare(`
      INSERT INTO chat_operations (
        id, session_id, stream_id, message_id, parent_id, turn_id, type, status,
        title, context_json, started_at, updated_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      input.sessionId,
      input.streamId ?? null,
      input.messageId ?? null,
      input.parentId ?? null,
      input.turnId ?? null,
      input.type,
      input.status ?? 'running',
      input.title ?? null,
      stringifyContext(input.context),
      now,
      now,
    )
    return id
  }

  updateOperation(id: string | undefined, input: UpdateChatOperationInput): void {
    if (!id) return

    const db = getDatabase()
    const now = Date.now()
    db.prepare(`
      UPDATE chat_operations
      SET
        status = COALESCE(?, status),
        title = COALESCE(?, title),
        context_json = COALESCE(?, context_json),
        error_code = COALESCE(?, error_code),
        error_message = COALESCE(?, error_message),
        updated_at = ?,
        finished_at = CASE WHEN ? THEN COALESCE(finished_at, ?) ELSE finished_at END
      WHERE id = ?
    `).run(
      input.status ?? null,
      input.title ?? null,
      stringifyContext(input.context),
      input.errorCode ?? null,
      input.errorMessage ?? null,
      now,
      input.finished === true ? 1 : 0,
      now,
      id,
    )
  }

  finishOperation(
    id: string | undefined,
    status: ChatOperationStatus,
    input: Omit<UpdateChatOperationInput, 'status' | 'finished'> = {},
  ): void {
    this.updateOperation(id, {
      ...input,
      status,
      finished: true,
    })
  }
}
