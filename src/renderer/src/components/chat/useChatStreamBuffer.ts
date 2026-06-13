import { useEffect } from 'react'
import type { ChatMessage, ChatStreamEvent } from '@/shared/ipc'
import { readPiTextStreamDelta } from '@/shared/chatMessageParts'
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

function requireMessage(sessionId: string, messageId: string): ChatMessage {
  const messages = useChatStore.getState().messagesBySession[sessionId] ?? []
  const message = messages.find((item) => item.id === messageId)
  if (!message) {
    throw new Error(`CHAT_STREAM_RENDER_INVARIANT: missing message ${messageId} in session ${sessionId}`)
  }
  return message
}

export function useChatStreamBuffer(): void {
  const applyChatStreamEvent = useChatStore((s) => s.applyChatStreamEvent)
  const subscribeChatStream = useChatStore((s) => s.subscribeChatStream)

  useEffect(() => {
    let disposed = false

    const completeMessageRuntimes = (event: ChatStreamEvent): void => {
      const message = requireMessage(event.sessionId, event.messageId)
      const parts = message.parts

      parts.forEach((part, index) => {
        if (part.type !== 'text' && part.type !== 'thinking') return
        if (!part.text.trim()) return

        streamingRenderEngine.dispatch({
          partKey: `${event.sessionId}:${event.messageId}:${index}`,
          type: 'complete',
        })
      })
    }

    const appendTextDeltaToRuntime = (event: ChatStreamEvent): void => {
      if (event.kind !== 'chat.pi.event') return

      const piEvent = (event as ChatStreamEvent<'chat.pi.event'>).payload.event
      const textDelta = readPiTextStreamDelta(piEvent)
      if (!textDelta) return

      const message = requireMessage(event.sessionId, event.messageId)
      const partKey = streamingRenderEngine.resolveDeltaPartKey({
        sessionId: event.sessionId,
        messageId: event.messageId,
        message,
        partType: textDelta.partType,
        delta: textDelta.delta,
      })

      streamingRenderEngine.dispatch({
        partKey,
        text: textDelta.delta,
        type: 'append',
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

      // Resolve the part key against pre-delta message parts; the store write below mutates that shape.
      appendTextDeltaToRuntime(event)
      applyChatStreamEvent(event)
    })

    return () => {
      disposed = true
      dispose()
    }
  }, [applyChatStreamEvent, subscribeChatStream])
}
