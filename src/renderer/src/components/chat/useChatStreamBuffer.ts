import { useEffect } from 'react'
import type { ChatStreamEvent } from '@/shared/ipc'
import { useChatStore } from '../../store/useChatStore'
import { createAdaptiveMarkdownScheduler } from '../markdown-runtime'
import { streamingRenderEngine } from '../streaming-render/engine/streamingRenderEngine'

type PendingCharEvent = {
  event: ChatStreamEvent<'chat.stream.delta'>
  remaining: string[]
}

type TerminalEvent =
  | ChatStreamEvent<'chat.stream.completed'>
  | ChatStreamEvent<'chat.stream.error'>
  | ChatStreamEvent<'chat.stream.cancelled'>

function toDeltaEvent(event: ChatStreamEvent): ChatStreamEvent<'chat.stream.delta'> | null {
  if (event.kind !== 'chat.stream.delta') {
    return null
  }

  return event as ChatStreamEvent<'chat.stream.delta'>
}

type IntlSegmenter = {
  segment(input: string): Iterable<{ segment: string }>
}

function segmentText(text: string): string[] {
  if (!text) return []

  const Segmenter = (Intl as typeof Intl & {
    Segmenter: new (locales?: string | string[], options?: { granularity: 'grapheme' }) => IntlSegmenter
  }).Segmenter
  const segmenter = new Segmenter(undefined, { granularity: 'grapheme' })
  return Array.from(segmenter.segment(text), (item) => item.segment)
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

    // Incremental per-message char counter — avoids O(n) queue traversal
    // on every flush tick and backlog threshold check.
    const pendingCharCounts = new Map<string, number>()

    const scheduler = createAdaptiveMarkdownScheduler()
    let timer: number | null = null

    const flushChars = (messageId?: string, force = false) => {
      const entries = messageId
        ? [[messageId, pendingByMessage.get(messageId) ?? []] as const]
        : Array.from(pendingByMessage.entries())

      for (const [currentMessageId, queue] of entries) {
        if (!queue.length) {
          if (messageId) pendingByMessage.delete(currentMessageId)
        } else {
          let emittedChars = 0
          const backlogChars = pendingCharCounts.get(currentMessageId) ?? 0
          const batchSize = force ? backlogChars : scheduler.pickBatchSize(backlogChars)

          // Resolve the message once per flush tick per messageId,
          // avoiding repeated O(n) store lookups inside the inner loop.
          const sessionId = queue[0]?.event.sessionId
          const messages = sessionId
            ? (useChatStore.getState().messagesBySession[sessionId] ?? [])
            : []
          const message = messages.find((m) => m.id === currentMessageId)

          // Cache the resolved partKey per partType within this flush tick.
          // During a single tick the message structure doesn't change, so the
          // partKey is stable for a given partType.
          let cachedPartType: string | null = null
          let cachedPartKey: ReturnType<typeof streamingRenderEngine.resolveDeltaPartKey> | null = null

          while (queue.length > 0 && emittedChars < batchSize) {
            const next = queue[0]
            if (!next) break

            const chunkSize = Math.min(batchSize - emittedChars, next.remaining.length)
            const chunk = next.remaining.splice(0, chunkSize).join('')

            if (chunk) {
              emittedChars += chunkSize

              // Re-resolve only when partType changes within the same message
              const partType = next.event.payload.partType
              if (partType !== cachedPartType) {
                cachedPartKey = streamingRenderEngine.resolveDeltaPartKey({
                  sessionId: next.event.sessionId,
                  messageId: next.event.messageId,
                  message,
                  partType,
                })
                cachedPartType = partType
              }

              // Dual-write: the engine drives incremental rendering via
              // useSyncExternalStore, while the store maintains the canonical
              // message state used for copy, search, persistence, and the
              // isStreaming lifecycle. Both writes are synchronous, so
              // consistency is guaranteed within a single tick.
              streamingRenderEngine.dispatch({ type: 'append', partKey: cachedPartKey!, text: chunk })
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

          // Sync the incremental counter after splice
          pendingCharCounts.set(currentMessageId, Math.max((pendingCharCounts.get(currentMessageId) ?? 0) - emittedChars, 0))

          if (queue.length === 0) {
            pendingByMessage.delete(currentMessageId)
            pendingCharCounts.delete(currentMessageId)
          }
        }

        if (!pendingByMessage.has(currentMessageId)) {
          const terminalEvent = pendingTerminalByMessage.get(currentMessageId)
          if (terminalEvent) {
            pendingTerminalByMessage.delete(currentMessageId)
            if (terminalEvent.kind === 'chat.stream.completed') {
              streamingRenderEngine.completeMessage(terminalEvent.payload.message)
            }
            applyChatStreamEvent(terminalEvent)
          }
        }
      }
    }

    const scheduleFlush = () => {
      const { flushIntervalMs } = scheduler.getMetrics()
      timer = window.setTimeout(() => {
        flushChars()
        scheduleFlush()
      }, flushIntervalMs)
    }

    const longTaskObserver = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        scheduler.observeLongTask(entry.duration)
      }
    })
    longTaskObserver.observe({ type: 'longtask', buffered: false })

    scheduleFlush()

    const dispose = subscribeChatStream((event) => {
      const deltaEvent = toDeltaEvent(event)
      if (deltaEvent) {
        const graphemes = segmentText(deltaEvent.payload.delta)
        if (!graphemes.length) return

        const key = deltaEvent.messageId
        const queue = pendingByMessage.get(key) ?? []
        queue.push({ event: deltaEvent, remaining: graphemes })
        pendingByMessage.set(key, queue)

        // Update incremental counter
        const current = pendingCharCounts.get(key) ?? 0
        pendingCharCounts.set(key, current + graphemes.length)

        if (current + graphemes.length > 1200) {
          window.requestAnimationFrame(() => flushChars())
        }
        return
      }

      if (isTerminalEvent(event)) {
        if (pendingByMessage.has(event.messageId)) {
          pendingTerminalByMessage.set(event.messageId, event)
          return
        }

        if (event.kind === 'chat.stream.completed') {
          streamingRenderEngine.completeMessage(event.payload.message)
        }
      }

      if (event.kind === 'chat.stream.started') {
        streamingRenderEngine.resetMessage(event.sessionId, event.messageId)
      }

      applyChatStreamEvent(event)
    })

    return () => {
      if (timer !== null) window.clearTimeout(timer)
      longTaskObserver.disconnect()
      flushChars(undefined, true)
      for (const event of pendingTerminalByMessage.values()) {
        if (event.kind === 'chat.stream.completed') {
          streamingRenderEngine.completeMessage(event.payload.message)
        }
        applyChatStreamEvent(event)
      }
      pendingByMessage.clear()
      pendingTerminalByMessage.clear()
      pendingCharCounts.clear()
      dispose()
    }
  }, [applyChatStreamEvent, subscribeChatStream])
}
