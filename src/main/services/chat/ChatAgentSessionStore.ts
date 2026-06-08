import { randomUUID } from 'node:crypto'
import type { AgentMessage } from '@earendil-works/pi-agent-core'
import { getDatabase } from '../database'
import { getLogger } from '../logging/LoggerService'

type ChatAgentMessageRow = {
  message_json: string
}

type CommitAgentTurnInput = {
  messages: AgentMessage[]
  runId: string
  sessionId: string
  turnId: string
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
        AND status = 'committed'
      ORDER BY seq ASC, created_at ASC, rowid ASC
    `).all(sessionId) as ChatAgentMessageRow[]

    return rows
      .map((row) => parseAgentMessage(row.message_json))
      .filter((message): message is AgentMessage => message !== null)
  }

  commitTurn(input: CommitAgentTurnInput): number {
    if (input.messages.length === 0) return 0

    const db = getDatabase()
    const tx = db.transaction(() => {
      const now = Date.now()
      const maxSeqRow = db.prepare(`
        SELECT COALESCE(MAX(seq), 0) AS max_seq
        FROM chat_agent_messages
        WHERE session_id = ?
      `).get(input.sessionId) as { max_seq: number }
      let seq = maxSeqRow.max_seq
      const insert = db.prepare(`
        INSERT INTO chat_agent_messages (
          id, session_id, run_id, turn_id, role, message_json, status, seq, created_at, committed_at
        )
        VALUES (?, ?, ?, ?, ?, ?, 'committed', ?, ?, ?)
      `)

      for (const message of input.messages) {
        seq += 1
        insert.run(
          randomUUID(),
          input.sessionId,
          input.runId,
          input.turnId,
          readRole(message),
          JSON.stringify(message),
          seq,
          now,
          now,
        )
      }
    })

    tx()
    return input.messages.length
  }
}
