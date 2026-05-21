import type { ChatStreamEvent } from '@/shared/ipc'
import { segmentGraphemes } from './streaming-text'

type TerminalEvent =
  | ChatStreamEvent<'chat.stream.completed'>
  | ChatStreamEvent<'chat.stream.error'>
  | ChatStreamEvent<'chat.stream.cancelled'>

type PendingCharEvent = {
  type: 'delta'
  event: ChatStreamEvent<'chat.stream.delta'>
  remaining: string[]
}

type PendingOrderedEvent = {
  type: 'event'
  event: ChatStreamEvent
}

type PendingStreamItem = PendingCharEvent | PendingOrderedEvent

export type ChatStreamBufferMessage = {
  messageId: string
  sessionId: string
  terminal: TerminalEvent | null
  deltaCount: number
  flushCount: number
  flushedChars: number
  maxBacklogChars: number
  longTaskCount: number
  startedAt: number
}

type DrainResult =
  | {
      type: 'delta'
      chunk: string
      emittedChars: number
      event: ChatStreamEvent<'chat.stream.delta'>
    }
  | {
      type: 'event'
      event: ChatStreamEvent
    }
  | null

const DEFAULT_CPS = 72
const ACTIVE_CPS = 120
const SETTLE_CPS = 220
const MAX_CPS = 360
const ACTIVE_INPUT_WINDOW_MS = 220
const SETTLE_AFTER_MS = 360
const TARGET_BUFFER_MS = 120
const LARGE_BACKLOG_CHARS = 1200

function getNow(): number {
  return typeof performance === 'undefined' ? Date.now() : performance.now()
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

class MessageStreamBuffer {
  readonly messageId: string
  readonly sessionId: string
  readonly startedAt = getNow()
  terminal: TerminalEvent | null = null
  deltaCount = 0
  flushCount = 0
  flushedChars = 0
  maxBacklogChars = 0
  longTaskCount = 0

  private queue: PendingStreamItem[] = []
  private backlogChars = 0
  private lastFlushAt = this.startedAt
  private lastInputAt = this.startedAt
  private chunkSizeEma = 1
  private arrivalCpsEma = DEFAULT_CPS

  constructor(event: ChatStreamEvent) {
    this.messageId = event.messageId
    this.sessionId = event.sessionId
  }

  get hasBacklog(): boolean {
    return this.backlogChars > 0
  }

  get hasWork(): boolean {
    return this.queue.length > 0 || Boolean(this.terminal)
  }

  get hasPendingItems(): boolean {
    return this.queue.length > 0
  }

  get snapshot(): ChatStreamBufferMessage {
    return {
      messageId: this.messageId,
      sessionId: this.sessionId,
      terminal: this.terminal,
      deltaCount: this.deltaCount,
      flushCount: this.flushCount,
      flushedChars: this.flushedChars,
      maxBacklogChars: this.maxBacklogChars,
      longTaskCount: this.longTaskCount,
      startedAt: this.startedAt,
    }
  }

  enqueue(event: ChatStreamEvent<'chat.stream.delta'>, chars: string[]): void {
    if (!chars.length) return

    const now = getNow()
    const deltaMs = Math.max(1, now - this.lastInputAt)
    const instantCps = chars.length * 1000 / deltaMs

    this.queue.push({ event, remaining: chars, type: 'delta' })
    this.backlogChars += chars.length
    this.deltaCount += 1
    this.maxBacklogChars = Math.max(this.maxBacklogChars, this.backlogChars)
    this.chunkSizeEma = this.chunkSizeEma * 0.65 + chars.length * 0.35
    this.arrivalCpsEma = this.arrivalCpsEma * 0.8 + clamp(instantCps, DEFAULT_CPS, MAX_CPS * 2) * 0.2
    this.lastInputAt = now
  }

  observeLongTask(): void {
    this.longTaskCount += 1
  }

  enqueueEvent(event: ChatStreamEvent): void {
    this.queue.push({ event, type: 'event' })
  }

  drainNext(force = false): DrainResult {
    const first = this.queue[0]
    if (!first) return null

    if (first.type === 'event') {
      this.queue.shift()
      return {
        event: first.event,
        type: 'event',
      }
    }

    if (this.backlogChars <= 0) return null

    const batchSize = force ? this.backlogChars : this.pickBatchSize()
    let emittedChars = 0
    let sourceEvent: ChatStreamEvent<'chat.stream.delta'> | null = null
    const parts: string[] = []

    while (this.queue.length > 0 && emittedChars < batchSize) {
      const item = this.queue[0]
      if (!item) break
      if (item.type === 'event') break

      if (sourceEvent && item.event.payload.partType !== sourceEvent.payload.partType) break
      sourceEvent ??= item.event

      const take = Math.min(batchSize - emittedChars, item.remaining.length)
      parts.push(item.remaining.splice(0, take).join(''))
      emittedChars += take

      if (item.remaining.length === 0) {
        this.queue.shift()
      }
    }

    if (!sourceEvent || emittedChars <= 0) return null

    this.backlogChars = Math.max(this.backlogChars - emittedChars, 0)
    this.flushCount += 1
    this.flushedChars += emittedChars

    return {
      chunk: parts.join(''),
      emittedChars,
      event: sourceEvent,
      type: 'delta',
    }
  }

  private pickBatchSize(): number {
    const now = getNow()
    const frameMs = Math.max(8, Math.min(now - this.lastFlushAt, 50))
    const idleMs = now - this.lastInputAt
    const inputActive = idleMs <= ACTIVE_INPUT_WINDOW_MS
    const settling = !inputActive && idleMs >= SETTLE_AFTER_MS
    const targetLagChars = inputActive
      ? Math.max(1, Math.round(ACTIVE_CPS * TARGET_BUFFER_MS / 1000 + this.chunkSizeEma * 0.35))
      : 0
    const backlogPressure = targetLagChars > 0 ? this.backlogChars / targetLagChars : 1
    const arrivalPressure = this.arrivalCpsEma / ACTIVE_CPS
    const cps = this.backlogChars > LARGE_BACKLOG_CHARS
      ? MAX_CPS
      : inputActive
        ? clamp(ACTIVE_CPS * (backlogPressure * 0.7 + arrivalPressure * 0.3), DEFAULT_CPS, MAX_CPS)
        : settling
          ? SETTLE_CPS
          : ACTIVE_CPS

    const batchSize = Math.max(inputActive ? 1 : 2, Math.round(cps * frameMs / 1000))
    const desiredDisplay = inputActive ? Math.max(0, this.backlogChars - targetLagChars) : this.backlogChars
    this.lastFlushAt = now
    return clamp(Math.min(batchSize, desiredDisplay || batchSize), 1, this.backlogChars)
  }
}

export class ChatStreamBufferRuntime {
  private buffers = new Map<string, MessageStreamBuffer>()

  get(messageId: string): ChatStreamBufferMessage | undefined {
    return this.buffers.get(messageId)?.snapshot
  }

  ensure(event: ChatStreamEvent): MessageStreamBuffer {
    const existing = this.buffers.get(event.messageId)
    if (existing) return existing

    const created = new MessageStreamBuffer(event)
    this.buffers.set(event.messageId, created)
    return created
  }

  enqueueDelta(event: ChatStreamEvent<'chat.stream.delta'>): boolean {
    const chars = segmentStreamText(event.payload.delta)
    if (!chars.length) return false

    this.ensure(event).enqueue(event, chars)
    return true
  }

  enqueueEvent(event: ChatStreamEvent): void {
    this.ensure(event).enqueueEvent(event)
  }

  setTerminal(event: TerminalEvent): void {
    this.ensure(event).terminal = event
  }

  get hasWork(): boolean {
    for (const buffer of this.buffers.values()) {
      if (buffer.hasWork) return true
    }
    return false
  }

  drain(force = false): Array<{ buffer: ChatStreamBufferMessage; result: DrainResult }> {
    const drained: Array<{ buffer: ChatStreamBufferMessage; result: DrainResult }> = []

    for (const buffer of this.buffers.values()) {
      drained.push({ buffer: buffer.snapshot, result: buffer.drainNext(force) })
    }

    return drained
  }

  drainAll(): Array<{ buffer: ChatStreamBufferMessage; result: NonNullable<DrainResult> }> {
    const drained: Array<{ buffer: ChatStreamBufferMessage; result: NonNullable<DrainResult> }> = []
    let madeProgress = true

    while (madeProgress) {
      madeProgress = false
      for (const buffer of this.buffers.values()) {
        const result = buffer.drainNext(true)
        if (!result) continue

        madeProgress = true
        drained.push({ buffer: buffer.snapshot, result })
      }
    }

    return drained
  }

  takeReadyTerminals(): Array<{ buffer: ChatStreamBufferMessage; terminal: TerminalEvent }> {
    const ready: Array<{ buffer: ChatStreamBufferMessage; terminal: TerminalEvent }> = []

    for (const [messageId, buffer] of this.buffers.entries()) {
      if (!buffer.terminal || buffer.hasPendingItems) continue

      ready.push({ buffer: buffer.snapshot, terminal: buffer.terminal })
      this.buffers.delete(messageId)
    }

    return ready
  }

  observeLongTask(): void {
    for (const buffer of this.buffers.values()) {
      buffer.observeLongTask()
    }
  }

  clear(): void {
    this.buffers.clear()
  }
}

export function segmentStreamText(text: string): string[] {
  return segmentGraphemes(text)
}
