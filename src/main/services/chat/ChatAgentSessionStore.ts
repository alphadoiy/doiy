import { randomUUID } from 'node:crypto'
import type { AgentMessage } from '@earendil-works/pi-agent-core'
import { getDatabase } from '../database'
import { getLogger } from '../logging/LoggerService'

type ChatAgentMessageRow = {
  message_json: string
}

const logger = getLogger('chat.agent-session')

function readRole(message: AgentMessage): string {
  const role = (message as { role?: unknown }).role
  return typeof role === 'string' ? role : 'unknown'
}

function parseAgentMessage(messageJson: string): AgentMessage | null {
  try {
    return JSON.parse(messageJson) as AgentMessage
  } catch (error) {
    logger.warn({
      error: error instanceof Error ? error.message : String(error),
      messageJsonPreview: messageJson.slice(0, 200),
    }, 'failed to parse agent session message json')
    return null
  }
}

export class ChatAgentSessionStore {
  listMessages(sessionId: string): AgentMessage[] {
    const db = getDatabase()
    const rows = db.prepare(`
      SELECT message_json
      FROM chat_agent_messages
      WHERE session_id = ?
      ORDER BY created_at ASC, rowid ASC
    `).all(sessionId) as ChatAgentMessageRow[]

    return rows
      .map((row) => parseAgentMessage(row.message_json))
      .filter((message): message is AgentMessage => message !== null)
  }

  appendMessage(sessionId: string, message: AgentMessage): void {
    const db = getDatabase()
    db.prepare(`
      INSERT INTO chat_agent_messages (
        id, session_id, role, message_json, created_at
      )
      VALUES (?, ?, ?, ?, ?)
    `).run(
      randomUUID(),
      sessionId,
      readRole(message),
      JSON.stringify(message),
      Date.now(),
    )
  }
}
