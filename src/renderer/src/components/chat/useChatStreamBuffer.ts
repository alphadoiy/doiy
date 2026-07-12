import { useEffect } from 'react'
import type { ChatMessage, ChatStreamEvent } from '@/shared/ipc'
import { useChatStore } from '../../store/useChatStore'
import { createStreamPartKey, streamingRenderEngine } from '../streaming-render/engine/streamingRenderEngine'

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

export type ChatStreamBufferRuntime = Pick<typeof streamingRenderEngine, 'dispatch' | 'releaseMessage' | 'resetMessage'>

type ApplyChatStreamBufferEventInput = {
  applyChatStreamEvent: (event: ChatStreamEvent) => void
  event: ChatStreamEvent
  readMessage?: (sessionId: string, messageId: string) => ChatMessage
  runtime?: ChatStreamBufferRuntime
}

export function applyChatStreamBufferEvent({
  applyChatStreamEvent,
  event,
  readMessage = requireMessage,
  runtime = streamingRenderEngine,
}: ApplyChatStreamBufferEventInput): void {
  const completeMessageRuntimes = (): void => {
    const message = readMessage(event.sessionId, event.messageId)
    const parts = message.parts

    parts.forEach((part) => {
      if (part.type !== 'text' && part.type !== 'thinking') return
      if (!part.text.trim()) return

      runtime.dispatch({
        partKey: createStreamPartKey(event.sessionId, event.messageId, part.partId),
        type: 'complete',
      })
    })
  }

  const appendTextDeltaToRuntime = (): void => {
    if (event.kind !== 'chat.pi.event') return

    const mutations = (event as ChatStreamEvent<'chat.pi.event'>).payload.mutations
    for (const mutation of mutations) {
      if (mutation.type !== 'assistant-text-delta') continue
      runtime.dispatch({
        partKey: createStreamPartKey(event.sessionId, event.messageId, mutation.partId),
        text: mutation.delta,
        type: 'append',
      })
    }
  }

  if (isTerminalEvent(event)) {
    if (event.kind === 'chat.stream.completed' || event.kind === 'chat.stream.error') {
      completeMessageRuntimes()
    }
    runtime.releaseMessage(event.payload.message, 20_000)
    applyChatStreamEvent(event)
    return
  }

  if (event.kind === 'chat.stream.started') {
    runtime.resetMessage(event.sessionId, event.messageId)
  }

  appendTextDeltaToRuntime()
  applyChatStreamEvent(event)
}

export function useChatStreamBuffer(): void {
  const applyChatStreamEvent = useChatStore((s) => s.applyChatStreamEvent)
  const subscribeChatStream = useChatStore((s) => s.subscribeChatStream)

  useEffect(() => {
    let disposed = false

    const dispose = subscribeChatStream((event) => {
      if (disposed) return
      applyChatStreamBufferEvent({ applyChatStreamEvent, event })
    })

    return () => {
      disposed = true
      dispose()
    }
  }, [applyChatStreamEvent, subscribeChatStream])
}
