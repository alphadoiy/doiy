import { useEffect } from 'react'
import type { ChatStreamEvent } from '@/shared/ipc'
import { useChatStore } from '../../store/useChatStore'

type SegmenterLike = {
  segment(input: string): Iterable<{ segment: string }>
}

type SegmenterConstructor = new (
  locales?: string | string[],
  options?: { granularity: 'grapheme' },
) => SegmenterLike

type PendingCharEvent = {
  event: ChatStreamEvent<'chat.stream.delta'>
  remaining: string[]
}

type TerminalEvent =
  | ChatStreamEvent<'chat.stream.completed'>
  | ChatStreamEvent<'chat.stream.error'>
  | ChatStreamEvent<'chat.stream.cancelled'>

const FLUSH_INTERVAL_MS = 40
const CHARS_PER_TICK = 3

function toDeltaEvent(event: ChatStreamEvent): ChatStreamEvent<'chat.stream.delta'> | null {
  if (event.kind !== 'chat.stream.delta') {
    return null
  }

  return event as ChatStreamEvent<'chat.stream.delta'>
}

function segmentText(text: string): string[] {
  if (!text) return []

  const Segmenter = (Intl as typeof Intl & { Segmenter?: SegmenterConstructor }).Segmenter
  if (Segmenter) {
    const segmenter = new Segmenter(undefined, { granularity: 'grapheme' })
    return Array.from(segmenter.segment(text), (item) => item.segment)
  }

  return Array.from(text)
}

function isTerminalEvent(event: ChatStreamEvent): event is TerminalEvent {
  return (
    event.kind === 'chat.stream.completed'
    || event.kind === 'chat.stream.error'
    || event.kind === 'chat.stream.cancelled'
  )
}

export function useChatStreamBuffer(): void {
  const applyChatStreamEvent = useChatStore((s) => s.applyChatStreamEvent)
  const subscribeChatStream = useChatStore((s) => s.subscribeChatStream)

  useEffect(() => {
    const pendingByMessage = new Map<string, PendingCharEvent[]>()
    const pendingTerminalByMessage = new Map<string, TerminalEvent>()

    const flushChars = (messageId?: string, force = false) => {
      const entries = messageId
        ? [[messageId, pendingByMessage.get(messageId) ?? []] as const]
        : Array.from(pendingByMessage.entries())

      for (const [currentMessageId, queue] of entries) {
        if (!queue.length) {
          if (messageId) pendingByMessage.delete(currentMessageId)
        } else {
          let emittedChars = 0

          while (queue.length > 0 && (force || emittedChars < CHARS_PER_TICK)) {
            const next = queue[0]
            if (!next) break

            const chunkSize = force ? next.remaining.length : Math.min(CHARS_PER_TICK - emittedChars, next.remaining.length)
            const chunk = next.remaining.splice(0, chunkSize).join('')

            if (chunk) {
              emittedChars += chunkSize
              applyChatStreamEvent({
                ...next.event,
                payload: {
                  ...next.event.payload,
                  delta: chunk,
                  fullText: undefined,
                },
              })
            }

            if (next.remaining.length === 0) {
              queue.shift()
            }
          }

          if (queue.length === 0) {
            pendingByMessage.delete(currentMessageId)
          }
        }

        if (!pendingByMessage.has(currentMessageId)) {
          const terminalEvent = pendingTerminalByMessage.get(currentMessageId)
          if (terminalEvent) {
            pendingTerminalByMessage.delete(currentMessageId)
            applyChatStreamEvent(terminalEvent)
          }
        }
      }
    }

    const timer = window.setInterval(() => {
      flushChars()
    }, FLUSH_INTERVAL_MS)

    const dispose = subscribeChatStream((event) => {
      const deltaEvent = toDeltaEvent(event)
      if (deltaEvent) {
        const graphemes = segmentText(deltaEvent.payload.delta)
        if (!graphemes.length) return

        const key = deltaEvent.messageId
        const queue = pendingByMessage.get(key) ?? []
        queue.push({ event: deltaEvent, remaining: graphemes })
        pendingByMessage.set(key, queue)
        return
      }

      if (isTerminalEvent(event)) {
        if (pendingByMessage.has(event.messageId)) {
          pendingTerminalByMessage.set(event.messageId, event)
          return
        }
      }

      applyChatStreamEvent(event)
    })

    return () => {
      window.clearInterval(timer)
      flushChars(undefined, true)
      for (const event of pendingTerminalByMessage.values()) {
        applyChatStreamEvent(event)
      }
      pendingByMessage.clear()
      pendingTerminalByMessage.clear()
      dispose()
    }
  }, [applyChatStreamEvent, subscribeChatStream])
}
