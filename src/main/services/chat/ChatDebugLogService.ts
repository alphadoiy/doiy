import fs from 'node:fs'
import path from 'node:path'
import type { ChatStreamEvent } from '@/shared/ipc'

const CHAT_LOG_ROOT = path.resolve('.doiy', 'runtime', 'chat-logs')
const MAX_STRING_LENGTH = 20_000
const MAX_ARRAY_LENGTH = 200
const ENABLED_VALUES = new Set(['1', 'true', 'yes', 'on'])

type ChatDebugLogEntry = {
  type: string
  timestamp: number
  streamId: string
  sessionId: string
  messageId?: string
  data?: unknown
}

function dateFolderName(timestamp: number): string {
  return new Date(timestamp).toISOString().slice(0, 10)
}

function safeFileName(value: string): string {
  return value.replace(/[^a-zA-Z0-9_.-]/g, '_')
}

function chatDebugLogsEnabled(): boolean {
  return ENABLED_VALUES.has(String(process.env.DOIY_CHAT_DEBUG_LOGS ?? '').trim().toLowerCase())
}

function truncateString(value: string): string {
  if (value.length <= MAX_STRING_LENGTH) return value
  return `${value.slice(0, MAX_STRING_LENGTH)}\n...[truncated ${value.length - MAX_STRING_LENGTH} chars]`
}

function sanitizeForLog(value: unknown, depth = 0): unknown {
  if (typeof value === 'string') return truncateString(value)
  if (typeof value !== 'object' || value === null) return value
  if (depth >= 8) return '[max-depth]'
  if (Array.isArray(value)) {
    const items = value.slice(0, MAX_ARRAY_LENGTH).map((item) => sanitizeForLog(item, depth + 1))
    if (value.length > MAX_ARRAY_LENGTH) {
      items.push(`[truncated ${value.length - MAX_ARRAY_LENGTH} items]`)
    }
    return items
  }

  const result: Record<string, unknown> = {}
  for (const [key, item] of Object.entries(value)) {
    result[key] = sanitizeForLog(item, depth + 1)
  }
  return result
}

export class ChatDebugLogService {
  createStreamLog(input: {
    streamId: string
    sessionId: string
    messageId: string
    userMessageId: string
    model: string
    mode: string
    selectedSkillSlugs: string[]
  }): string | undefined {
    if (!chatDebugLogsEnabled()) return undefined

    const now = Date.now()
    const dir = path.join(CHAT_LOG_ROOT, dateFolderName(now))
    fs.mkdirSync(dir, { recursive: true })

    const filePath = path.join(dir, `${safeFileName(input.streamId)}.jsonl`)
    this.append(filePath, {
      type: 'stream.created',
      timestamp: now,
      streamId: input.streamId,
      sessionId: input.sessionId,
      messageId: input.messageId,
      data: {
        userMessageId: input.userMessageId,
        model: input.model,
        mode: input.mode,
        selectedSkillSlugs: input.selectedSkillSlugs,
        logPath: filePath,
      },
    })
    return filePath
  }

  append(filePath: string | undefined, entry: ChatDebugLogEntry): void {
    if (!filePath) return
    try {
      fs.mkdirSync(path.dirname(filePath), { recursive: true })
      fs.appendFileSync(filePath, `${JSON.stringify(sanitizeForLog(entry))}\n`, 'utf8')
    } catch {
      // Debug logging must never affect chat streaming.
    }
  }

  appendEvent(filePath: string | undefined, event: ChatStreamEvent): void {
    this.append(filePath, {
      type: 'stream.event',
      timestamp: event.timestamp,
      streamId: event.streamId,
      sessionId: event.sessionId,
      messageId: event.messageId,
      data: {
        eventId: event.eventId,
        seq: event.seq,
        stage: event.stage,
        kind: event.kind,
        payload: event.payload,
      },
    })
  }
}
