import { useEffect } from 'react'
import type { ChatStreamEvent } from '@/shared/ipc'
import { useChatStore } from '../../store/useChatStore'
import { streamingRenderEngine } from '../streaming-render/engine/streamingRenderEngine'
import { ChatStreamBufferRuntime } from './chat-stream-buffer-runtime'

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
    const bufferRuntime = new ChatStreamBufferRuntime()
    let frame: number | null = null
    let disposed = false

    const reportPerf = (
      perf: ReturnType<ChatStreamBufferRuntime['get']>,
      terminalKind: TerminalEvent['kind'],
    ) => {
      if (!import.meta.env.DEV) {
        return
      }

      if (!perf) return

      console.info('[chat-stream-perf:summary]', {
        messageId: perf.messageId,
        terminalKind,
        durationMs: Math.round(performance.now() - perf.startedAt),
        deltaCount: perf.deltaCount,
        flushCount: perf.flushCount,
        flushedChars: perf.flushedChars,
        maxBacklogChars: perf.maxBacklogChars,
        longTaskCount: perf.longTaskCount,
      })
    }

    const completeMessageRuntimes = (event: ChatStreamEvent): void => {
      const messages = useChatStore.getState().messagesBySession[event.sessionId] ?? []
      const message = messages.find((m) => m.id === event.messageId)
      const parts = message?.parts ?? []

      parts.forEach((part, index) => {
        if (part.type !== 'text' && part.type !== 'thinking') return
        if (!part.text.trim()) return

        streamingRenderEngine.dispatch({
          partKey: `${event.sessionId}:${event.messageId}:${index}`,
          type: 'complete',
        })
      })
    }

    const flushChars = (force = false) => {
      const drained = force ? bufferRuntime.drainAll() : bufferRuntime.drain()

      for (const { result } of drained) {
        if (!result) continue

        if (result.type === 'event') {
          applyChatStreamEvent(result.event)
          continue
        }

        if (!result.chunk) continue

        const messages = useChatStore.getState().messagesBySession[result.event.sessionId] ?? []
        const message = messages.find((m) => m.id === result.event.messageId)
        const partKey = streamingRenderEngine.resolveDeltaPartKey({
          sessionId: result.event.sessionId,
          messageId: result.event.messageId,
          message,
          partType: result.event.payload.partType,
        })

        streamingRenderEngine.dispatch({ type: 'append', partKey, text: result.chunk })
        applyChatStreamEvent({
          ...result.event,
          payload: {
            ...result.event.payload,
            delta: result.chunk,
            fullText: undefined,
          },
        })
      }

      for (const { buffer, terminal } of bufferRuntime.takeReadyTerminals()) {
        if (terminal.kind === 'chat.stream.completed') {
          completeMessageRuntimes(terminal)
          streamingRenderEngine.releaseMessage(terminal.payload.message, 20_000)
        }
        applyChatStreamEvent(terminal)
        reportPerf(buffer, terminal.kind)
      }
    }

    const scheduleFlush = () => {
      if (disposed || frame !== null || !bufferRuntime.hasWork) return

      frame = window.requestAnimationFrame(() => {
        frame = null
        flushChars()
        if (bufferRuntime.hasWork) scheduleFlush()
      })
    }

    let longTaskObserver: PerformanceObserver | null = null
    if ('PerformanceObserver' in window) {
      try {
        longTaskObserver = new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) {
            if (entry.duration <= 50) continue
            bufferRuntime.observeLongTask()
          }
        })
        longTaskObserver.observe({ type: 'longtask', buffered: false })
      } catch {
        longTaskObserver = null
      }
    }

    const dispose = subscribeChatStream((event) => {
      const deltaEvent = toDeltaEvent(event)
      if (deltaEvent) {
        if (bufferRuntime.enqueueDelta(deltaEvent)) scheduleFlush()
        return
      }

      if (isTerminalEvent(event)) {
        bufferRuntime.setTerminal(event)
        scheduleFlush()
        return
      }

      if (event.kind === 'chat.stream.started') {
        streamingRenderEngine.resetMessage(event.sessionId, event.messageId)
        bufferRuntime.ensure(event)
        applyChatStreamEvent(event)
        return
      }

      bufferRuntime.enqueueEvent(event)
      scheduleFlush()
    })

    return () => {
      disposed = true
      if (frame !== null) window.cancelAnimationFrame(frame)
      longTaskObserver?.disconnect()
      flushChars(true)
      bufferRuntime.clear()
      dispose()
    }
  }, [applyChatStreamEvent, subscribeChatStream])
}
