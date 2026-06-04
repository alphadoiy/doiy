import { useEffect } from 'react'
import type { ChatStreamEvent } from '@/shared/ipc'
import { useChatStore } from '../../store/useChatStore'
import { streamingRenderEngine } from '../streaming-render/engine/streamingRenderEngine'

type TerminalEvent =
  | ChatStreamEvent<'chat.stream.completed'>
  | ChatStreamEvent<'chat.stream.error'>
  | ChatStreamEvent<'chat.stream.cancelled'>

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
    let disposed = false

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

    const dispose = subscribeChatStream((event) => {
      if (disposed) return

      if (isTerminalEvent(event)) {
        if (event.kind === 'chat.stream.completed') {
          completeMessageRuntimes(event)
          streamingRenderEngine.releaseMessage(event.payload.message, 20_000)
        }
        applyChatStreamEvent(event)
        return
      }

      if (event.kind === 'chat.stream.started') {
        streamingRenderEngine.resetMessage(event.sessionId, event.messageId)
      }

      applyChatStreamEvent(event)
    })

    return () => {
      disposed = true
      dispose()
    }
  }, [applyChatStreamEvent, subscribeChatStream])
}
