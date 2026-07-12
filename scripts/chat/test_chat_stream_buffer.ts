import assert from 'node:assert/strict'
import type { ChatMessage, ChatMessagePart, ChatSession, ChatStreamEvent, ChatStreamEventKind, ChatStreamEventPayloadMap } from '../../src/shared/ipc'
import { applyChatStreamBufferEvent, type ChatStreamBufferRuntime } from '../../src/renderer/src/components/chat/useChatStreamBuffer'
import type { StreamingRenderCommand } from '../../src/renderer/src/components/streaming-render/engine/streamingRenderEngine'

const session: ChatSession = {
  archivedAt: null,
  createdAt: 1,
  id: 'buffer-session',
  lastMessageAt: 1,
  title: 'buffer test',
  titleSource: 'manual',
  updatedAt: 1,
}

const userMessage: ChatMessage = {
  createdAt: 1,
  id: 'user-1',
  parts: [{ type: 'text', partId: 'text-1', text: 'question' }],
  role: 'user',
  sessionId: session.id,
  status: 'done',
  updatedAt: 1,
}

const assistantMessage: ChatMessage = {
  createdAt: 2,
  id: 'assistant-1',
  parts: [{ type: 'text', partId: 'text-1', text: '' }],
  role: 'assistant',
  sessionId: session.id,
  status: 'streaming',
  updatedAt: 2,
}

type RuntimeCall =
  | { type: 'apply'; kind: ChatStreamEventKind }
  | { type: 'dispatch'; command: StreamingRenderCommand }
  | { type: 'release'; delayMs: number | undefined; messageId: string }
  | { type: 'reset'; messageId: string; sessionId: string }

function streamEvent<K extends ChatStreamEventKind>(
  kind: K,
  seq: number,
  stage: ChatStreamEvent<K>['stage'],
  payload: ChatStreamEventPayloadMap[K],
): ChatStreamEvent<K> {
  return {
    eventId: `buffer-event-${seq}`,
    kind,
    messageId: assistantMessage.id,
    payload,
    seq,
    sessionId: session.id,
    stage,
    streamId: 'stream-1',
    timestamp: seq,
    version: 1,
  }
}

function createRuntimeRecorder(calls: RuntimeCall[]): ChatStreamBufferRuntime {
  return {
    dispatch(command) {
      calls.push({ type: 'dispatch', command })
    },
    releaseMessage(message, delayMs) {
      calls.push({ type: 'release', delayMs, messageId: message.id })
    },
    resetMessage(sessionId, messageId) {
      calls.push({ type: 'reset', messageId, sessionId })
    },
  }
}

function runBufferEvent(input: {
  calls: RuntimeCall[]
  event: ChatStreamEvent
  readMessage?: (sessionId: string, messageId: string) => ChatMessage
}): void {
  applyChatStreamBufferEvent({
    applyChatStreamEvent: (event) => {
      input.calls.push({ type: 'apply', kind: event.kind })
    },
    event: input.event,
    readMessage: input.readMessage,
    runtime: createRuntimeRecorder(input.calls),
  })
}

function assistantWithParts(parts: ChatMessagePart[], status: ChatMessage['status'] = 'streaming'): ChatMessage {
  return {
    ...assistantMessage,
    parts,
    status,
  }
}

{
  const calls: RuntimeCall[] = []
  runBufferEvent({
    calls,
    event: streamEvent('chat.stream.started', 1, 'start', {
      assistantMessage,
      session,
      userMessage,
    }),
  })

  assert.deepEqual(calls, [
    { type: 'reset', sessionId: session.id, messageId: assistantMessage.id },
    { type: 'apply', kind: 'chat.stream.started' },
  ])
}

{
  const calls: RuntimeCall[] = []
  runBufferEvent({
    calls,
    event: streamEvent('chat.pi.event', 2, 'update', {
      event: {
        assistantMessageEvent: { type: 'text_delta', delta: 'after' },
        message: { role: 'assistant' },
        type: 'message_update',
      },
      mutations: [
        { type: 'tool-upsert', toolPart: { type: 'tool', status: 'running', toolCallId: 'call-1', toolName: 'search' } },
        { type: 'assistant-text-delta', partId: 'text-2', partType: 'text', delta: 'after' },
      ],
    }),
  })

  assert.deepEqual(calls, [
    {
      type: 'dispatch',
      command: {
        partKey: `${session.id}:${assistantMessage.id}:text-2`,
        text: 'after',
        type: 'append',
      },
    },
    { type: 'apply', kind: 'chat.pi.event' },
  ])
}

{
  const calls: RuntimeCall[] = []
  const beforeTerminal = assistantWithParts([
    { type: 'text', partId: 'text-1', text: 'before ' },
    { type: 'tool', status: 'done', toolCallId: 'call-1', toolName: 'search' },
    { type: 'thinking', partId: 'thinking-1', text: 'checked' },
    { type: 'text', partId: 'text-2', text: 'after' },
    { type: 'thinking', partId: 'thinking-2', text: '' },
  ])
  const finalMessage = assistantWithParts([
    { type: 'text', partId: 'text-1', text: 'before ' },
    { type: 'tool', status: 'done', toolCallId: 'call-1', toolName: 'search' },
    { type: 'thinking', partId: 'thinking-1', text: 'checked' },
    { type: 'text', partId: 'text-2', text: 'after' },
  ], 'done')

  runBufferEvent({
    calls,
    event: streamEvent('chat.stream.completed', 3, 'complete', {
      finishReason: 'stop',
      message: finalMessage,
    }),
    readMessage: () => beforeTerminal,
  })

  assert.deepEqual(calls, [
    {
      type: 'dispatch',
      command: { partKey: `${session.id}:${assistantMessage.id}:text-1`, type: 'complete' },
    },
    {
      type: 'dispatch',
      command: { partKey: `${session.id}:${assistantMessage.id}:thinking-1`, type: 'complete' },
    },
    {
      type: 'dispatch',
      command: { partKey: `${session.id}:${assistantMessage.id}:text-2`, type: 'complete' },
    },
    { type: 'release', delayMs: 20_000, messageId: assistantMessage.id },
    { type: 'apply', kind: 'chat.stream.completed' },
  ])
}

{
  const calls: RuntimeCall[] = []
  const cancelledMessage = assistantWithParts([
    { type: 'text', partId: 'text-1', text: 'partial' },
  ], 'cancelled')

  runBufferEvent({
    calls,
    event: streamEvent('chat.stream.cancelled', 4, 'complete', {
      message: cancelledMessage,
    }),
    readMessage: () => {
      throw new Error('cancelled stream should not complete runtimes')
    },
  })

  assert.deepEqual(calls, [
    { type: 'release', delayMs: 20_000, messageId: assistantMessage.id },
    { type: 'apply', kind: 'chat.stream.cancelled' },
  ])
}

console.log('chat stream buffer tests passed')
