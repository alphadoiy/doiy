import fs from 'node:fs'
import path from 'node:path'
import type { ChatStreamEvent } from '@/shared/ipc'
import { getLogger } from '../logging/LoggerService'

const CHAT_LOG_ROOT = path.resolve('.doiy', 'runtime', 'chat-logs')
const MAX_STRING_LENGTH = 20_000
const MAX_ARRAY_LENGTH = 200
const ENABLED_VALUES = new Set(['1', 'true', 'yes', 'on'])
const DISABLED_VALUES = new Set(['0', 'false', 'no', 'off'])
const CONSOLE_ALL_VALUES = new Set(['1', 'true', 'yes', 'on', 'all'])
const CONSOLE_SUMMARY_VALUES = new Set(['summary', 'summaries'])
const VERBOSE_ENTRY_TYPES = new Set([
  'agent.pi_event.raw',
  'message.delta.appended',
  'message.delta.suppressed',
  'stream.event',
])
const logger = getLogger('chat.debug')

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
  const configured = String(process.env.DOIY_CHAT_DEBUG_LOGS ?? '').trim().toLowerCase()
  if (DISABLED_VALUES.has(configured)) return false
  if (ENABLED_VALUES.has(configured)) return true
  return true
}

function chatDebugConsoleMode(): 'off' | 'summary' | 'all' {
  const configured = String(process.env.DOIY_CHAT_DEBUG_CONSOLE ?? '').trim().toLowerCase()
  if (DISABLED_VALUES.has(configured)) return 'off'
  if (CONSOLE_ALL_VALUES.has(configured)) return 'all'
  if (CONSOLE_SUMMARY_VALUES.has(configured)) return 'summary'
  return 'summary'
}

function shouldMirrorToConsole(entry: ChatDebugLogEntry): boolean {
  const mode = chatDebugConsoleMode()
  if (mode === 'off') return false
  if (mode === 'all') return true
  return !VERBOSE_ENTRY_TYPES.has(entry.type)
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
  isEnabled(): boolean {
    return chatDebugLogsEnabled()
  }

  createStreamLog(input: {
    streamId: string
    sessionId: string
    messageId: string
    userMessageId: string
    model: string
    mode: string
    selectedSkillSlugs: string[]
    clientViewId?: string
    thinkingEnabled?: boolean
    wikiWriteback?: boolean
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
        wikiWriteback: input.wikiWriteback,
        thinkingEnabled: input.thinkingEnabled === true,
        clientViewId: input.clientViewId,
        selectedSkillSlugs: input.selectedSkillSlugs,
        logPath: filePath,
      },
    })
    return filePath
  }

  append(filePath: string | undefined, entry: ChatDebugLogEntry): void {
    if (shouldMirrorToConsole(entry)) {
      logger.debug({
        streamId: entry.streamId,
        sessionId: entry.sessionId,
        messageId: entry.messageId,
        eventType: entry.type,
        data: sanitizeForLog(entry.data),
      }, `chat debug: ${entry.type}`)
    }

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
