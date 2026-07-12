import assert from 'node:assert/strict'
import type {
  ChatMessage,
  ChatMessagePart,
  ChatSession,
  ChatStreamEvent,
  ChatStreamEventKind,
  ChatStreamEventPayloadMap,
  ChatToolApproval,
} from '../../src/shared/ipc'
import { TOOL_RESULT_THINKING_PLACEHOLDER } from '../../src/shared/chatThinking'
import type * as ChatStoreExports from '../../src/renderer/src/store/useChatStore'

type UseChatStore = typeof ChatStoreExports.useChatStore

const globalWithWindow = globalThis as typeof globalThis & { window?: unknown }
globalWithWindow.window = {}

const session: ChatSession = {
  archivedAt: null,
  createdAt: 1,
  id: 'store-stream-session',
  lastMessageAt: 1,
  title: 'store stream test',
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

function approval(status: ChatToolApproval['status']): ChatToolApproval {
  return {
    approvalId: 'approval-call-1',
    reason: 'needs review',
    riskLevel: 'review',
    status,
    toolCallId: 'call-1',
    toolName: 'search',
  }
}

function resetStore(useChatStore: UseChatStore): void {
  useChatStore.setState({
    activeStream: null,
    currentSessionId: null,
    error: null,
    inputDraftRequest: null,
    isInitialized: true,
    isLoadingMessages: false,
    isLoadingSessions: false,
    isSending: false,
    messagesBySession: {},
    model: 'test-model',
    pipelineMode: 'default',
    sessions: [],
    streamingMessageIds: {},
    wikiWritebackEnabled: true,
  })
}

function streamEvent<K extends ChatStreamEventKind>(
  kind: K,
  seq: number,
  stage: ChatStreamEvent<K>['stage'],
  payload: ChatStreamEventPayloadMap[K],
): ChatStreamEvent<K> {
  return {
    clientViewId: 'store-test',
    eventId: `event-${seq}`,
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

function assistantParts(useChatStore: UseChatStore): ChatMessagePart[] {
  return useChatStore.getState().messagesBySession[session.id]?.find((message) => message.id === assistantMessage.id)?.parts ?? []
}

export async function runChatStoreStreamEventTests(): Promise<void> {
  const importedStoreModule = await import('../../src/renderer/src/store/useChatStore')
  const chatStoreModule = (importedStoreModule.default ?? importedStoreModule) as typeof ChatStoreExports
  const { selectCurrentPendingChatToolApproval, useChatStore } = chatStoreModule

  {
    resetStore(useChatStore)
    useChatStore.getState().applyChatStreamEvent(streamEvent('chat.stream.started', 1, 'start', {
      assistantMessage,
      session,
      userMessage,
    }))

    const finalText = 'final answer without deltas'
    useChatStore.getState().applyChatStreamEvent(streamEvent('chat.stream.completed', 2, 'complete', {
      finishReason: 'stop',
      message: {
        ...assistantMessage,
        parts: [
          { type: 'text', partId: 'text-1', text: finalText },
          { type: 'citation', title: 'source', documentId: 'source-1' },
        ],
        status: 'done',
        updatedAt: 2,
      },
    }))

    const state = useChatStore.getState()
    const message = state.messagesBySession[session.id]?.find((item) => item.id === assistantMessage.id)
    assert.equal(message?.status, 'done')
    assert.equal(message?.parts[0]?.type === 'text' ? message.parts[0].text : null, finalText)
    assert.equal(message?.parts[1]?.type, 'citation')
    assert.equal(state.isSending, false)
    assert.equal(state.streamingMessageIds[assistantMessage.id], undefined)
  }

  {
    resetStore(useChatStore)
    useChatStore.getState().applyChatStreamEvent(streamEvent('chat.stream.started', 1, 'start', {
      assistantMessage,
      session,
      userMessage,
    }))
    useChatStore.getState().applyChatStreamEvent(streamEvent('chat.pi.event', 2, 'update', {
      event: {
        assistantMessageEvent: { type: 'text_delta', delta: 'before ' },
        message: { role: 'assistant' },
        type: 'message_update',
      },
      mutations: [{ type: 'assistant-text-delta', partId: 'text-1', partType: 'text', delta: 'before ' }],
    }))
    useChatStore.getState().applyChatStreamEvent(streamEvent('chat.pi.event', 3, 'update', {
      event: {
        args: {},
        toolCallId: 'call-1',
        toolName: 'search',
        type: 'tool_execution_start',
      },
      mutations: [{
        type: 'tool-upsert',
        toolPart: { type: 'tool', status: 'running', toolCallId: 'call-1', toolName: 'search' },
      }],
    }))
    useChatStore.getState().applyChatStreamEvent(streamEvent('chat.pi.event', 4, 'update', {
      event: {
        assistantMessageEvent: { type: 'text_delta', delta: 'after' },
        message: { role: 'assistant' },
        type: 'message_update',
      },
      mutations: [{ type: 'assistant-text-delta', partId: 'text-2', partType: 'text', delta: 'after' }],
    }))

    const parts = assistantParts(useChatStore)
    assert.deepEqual(parts.map((part) => part.type), ['text', 'tool', 'text'])
    assert.equal(parts[0]?.type === 'text' ? parts[0].partId : null, 'text-1')
    assert.equal(parts[2]?.type === 'text' ? parts[2].partId : null, 'text-2')
  }

  {
    resetStore(useChatStore)
    useChatStore.getState().applyChatStreamEvent(streamEvent('chat.stream.started', 1, 'start', {
      assistantMessage,
      session,
      userMessage,
    }))
    useChatStore.getState().applyChatStreamEvent(streamEvent('chat.pi.event', 2, 'update', {
      event: {
        approval: approval('pending'),
        inputPreview: '{"query":"doiy"}',
        type: 'tool_approval_required',
      },
      mutations: [{
        type: 'tool-upsert',
        toolPart: {
          approval: approval('pending'),
          input: '{"query":"doiy"}',
          status: 'running',
          type: 'tool',
          toolCallId: 'call-1',
          toolName: 'search',
        },
      }],
    }))

    assert.equal(selectCurrentPendingChatToolApproval(useChatStore.getState())?.approval.status, 'pending')

    useChatStore.getState().applyChatStreamEvent(streamEvent('chat.pi.event', 3, 'update', {
      event: {
        approval: approval('approved'),
        type: 'tool_approval_decided',
      },
      mutations: [{
        type: 'tool-upsert',
        toolPart: {
          approval: approval('approved'),
          status: 'running',
          type: 'tool',
          toolCallId: 'call-1',
          toolName: 'search',
        },
      }],
    }))

    const parts = assistantParts(useChatStore)
    const tool = parts.find((part) => part.type === 'tool')
    assert.equal(tool?.type === 'tool' ? tool.approval?.status : null, 'approved')
    assert.equal(tool?.type === 'tool' ? tool.input : null, '{"query":"doiy"}')
    assert.equal(selectCurrentPendingChatToolApproval(useChatStore.getState()), null)
  }

  {
    resetStore(useChatStore)
    assert.throws(() => {
      useChatStore.getState().applyChatStreamEvent(streamEvent('chat.pi.event', 1, 'update', {
        event: {
          assistantMessageEvent: { type: 'text_delta', delta: 'orphan' },
          message: { role: 'assistant' },
          type: 'message_update',
        },
        mutations: [{ type: 'assistant-text-delta', partId: 'text-1', partType: 'text', delta: 'orphan' }],
      }))
    }, /CHAT_STREAM_STORE_INVARIANT: missing message assistant-1/)
  }

  {
    resetStore(useChatStore)
    useChatStore.getState().applyChatStreamEvent(streamEvent('chat.stream.started', 1, 'start', {
      assistantMessage,
      session,
      userMessage,
    }))
    useChatStore.getState().applyChatStreamEvent(streamEvent('chat.stream.error', 2, 'complete', {
      error: {
        code: 'MODEL_ERROR',
        message: 'failed',
      },
      message: {
        ...assistantMessage,
        parts: [
          { type: 'thinking', partId: 'thinking-1', text: TOOL_RESULT_THINKING_PLACEHOLDER },
          { type: 'tool', status: 'done', toolCallId: 'call-1', toolName: 'search' },
        ],
        status: 'error',
        updatedAt: 2,
      },
    }))

    const state = useChatStore.getState()
    const message = state.messagesBySession[session.id]?.find((item) => item.id === assistantMessage.id)
    assert.equal(message?.status, 'error')
    assert.deepEqual(message?.parts.map((part) => part.type), ['tool'])
    assert.equal(state.isSending, false)
    assert.equal(state.streamingMessageIds[assistantMessage.id], undefined)
  }

  {
    resetStore(useChatStore)
    useChatStore.getState().applyChatStreamEvent(streamEvent('chat.stream.started', 1, 'start', {
      assistantMessage,
      session,
      userMessage,
    }))
    useChatStore.getState().applyChatStreamEvent(streamEvent('chat.stream.cancelled', 2, 'complete', {
      message: {
        ...assistantMessage,
        parts: [
          { type: 'text', partId: 'text-1', text: 'partial answer' },
          { type: 'thinking', partId: 'thinking-1', text: TOOL_RESULT_THINKING_PLACEHOLDER },
          { type: 'tool', status: 'done', toolCallId: 'call-1', toolName: 'search' },
        ],
        status: 'cancelled',
        updatedAt: 2,
      },
    }))

    const state = useChatStore.getState()
    const message = state.messagesBySession[session.id]?.find((item) => item.id === assistantMessage.id)
    assert.equal(message?.status, 'cancelled')
    assert.deepEqual(message?.parts.map((part) => part.type), ['text', 'tool'])
    assert.equal(message?.parts[0]?.type === 'text' ? message.parts[0].text : null, 'partial answer')
    assert.equal(state.isSending, false)
    assert.equal(state.streamingMessageIds[assistantMessage.id], undefined)
  }

  console.log('chat store stream event tests passed')
}
