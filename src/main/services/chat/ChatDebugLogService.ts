import fs from 'node:fs'
import path from 'node:path'
import type { ChatStreamEvent } from '@/shared/ipc'
import { getLogger, sanitizeLogValue } from '../logging/LoggerService'

const CHAT_LOG_ROOT = path.resolve('.doiy', 'runtime', 'chat-logs')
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

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null
}

function summarizeMessage(message: unknown): unknown {
  const record = asRecord(message)
  if (!record) return undefined
  const parts = Array.isArray(record.parts)
    ? record.parts.map((part) => {
        const partRecord = asRecord(part)
        return partRecord
          ? {
              type: partRecord.type,
              status: partRecord.status,
              toolName: partRecord.toolName,
              textLength: typeof partRecord.text === 'string' ? partRecord.text.length : undefined,
            }
          : { type: typeof part }
      })
    : undefined
  return {
    id: record.id,
    role: record.role,
    status: record.status,
    partCount: parts?.length,
    parts,
  }
}

function summarizePiEvent(event: unknown): unknown {
  const record = asRecord(event)
  if (!record) return undefined
  switch (record.type) {
    case 'message_update': {
      const assistantMessageEvent = asRecord(record.assistantMessageEvent)
      return {
        type: record.type,
        deltaType: assistantMessageEvent?.type,
        deltaLength: typeof assistantMessageEvent?.delta === 'string' ? assistantMessageEvent.delta.length : undefined,
      }
    }
    case 'tool_execution_start':
    case 'tool_execution_update':
    case 'tool_execution_end':
      return {
        type: record.type,
        toolCallId: record.toolCallId,
        toolName: record.toolName,
        isError: record.isError,
      }
    case 'tool_approval_required':
    case 'tool_approval_decided': {
      const approval = asRecord(record.approval)
      return {
        type: record.type,
        approvalId: approval?.approvalId,
        toolCallId: approval?.toolCallId,
        toolName: approval?.toolName,
        riskLevel: approval?.riskLevel,
        status: approval?.status,
      }
    }
    case 'agent_end':
      return {
        type: record.type,
        messageCount: Array.isArray(record.messages) ? record.messages.length : undefined,
      }
    default:
      return { type: record.type }
  }
}

function summarizeStreamPayload(event: ChatStreamEvent): unknown {
  const payload = asRecord(event.payload)
  switch (event.kind) {
    case 'chat.pi.event': {
      const piEvent = event as ChatStreamEvent<'chat.pi.event'>
      return {
        event: summarizePiEvent(piEvent.payload.event),
        mutationTypes: piEvent.payload.mutations.map((mutation) => mutation.type),
      }
    }
    case 'chat.stream.started':
      return {
        sessionId: asRecord(payload?.session)?.id,
        userMessageId: asRecord(payload?.userMessage)?.id,
        assistantMessageId: asRecord(payload?.assistantMessage)?.id,
      }
    case 'chat.stream.completed':
      return {
        finishReason: payload?.finishReason,
        message: summarizeMessage(payload?.message),
      }
    case 'chat.stream.error':
      return {
        error: payload?.error,
        message: summarizeMessage(payload?.message),
      }
    case 'chat.stream.cancelled':
      return { message: summarizeMessage(payload?.message) }
    case 'chat.session.updated':
      return {
        sessionId: asRecord(payload?.session)?.id,
        title: asRecord(payload?.session)?.title,
      }
    default:
      return sanitizeLogValue(event.payload)
  }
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
        data: sanitizeLogValue(entry.data),
      }, `chat debug: ${entry.type}`)
    }

    if (!filePath) return
    try {
      fs.mkdirSync(path.dirname(filePath), { recursive: true })
      fs.appendFileSync(filePath, `${JSON.stringify(sanitizeLogValue(entry))}\n`, 'utf8')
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
        payload: summarizeStreamPayload(event),
      },
    })
  }
}
