import { create } from 'zustand'
import type {
  ChatMessage,
  ChatPipelineMode,
  ChatSession,
  ChatStreamEvent,
  ChatMessageErrorPart,
  ChatToolApproval,
  PiAgentStreamEvent,
  RichInputDocument,
  RichInputSubmitPayload,
  SkillMention,
  SettingsChangedPayload,
} from '@/shared/ipc'
import { appendAssistantTextDelta } from '@/shared/chatMessageParts'
import { removeToolResultThinkingPlaceholders } from '@/shared/chatThinking'
import { useTabStore } from './useTabStore'
import { getLogger } from '../lib/logger'
import { getCaughtErrorMessage, getErrorMessage } from './apiResult'

const logger = getLogger('chat.store')
let releaseSettingsChangedSubscription: (() => void) | null = null
let bootstrapPromise: Promise<void> | null = null

let nextErrorId = 0

function makeErrorMessage(text: string): ChatMessage {
  return {
    id: `error-${Date.now()}-${++nextErrorId}`,
    sessionId: '',
    role: 'assistant',
    parts: [{ type: 'error', message: text } as ChatMessageErrorPart],
    status: 'error',
    createdAt: Date.now(),
    updatedAt: Date.now(),
  }
}

interface ActiveStreamState {
  streamId: string
  sessionId: string
  messageId: string
}

interface ChatState {
  sessions: ChatSession[]
  currentSessionId: string | null
  messagesBySession: Record<string, ChatMessage[]>
  activeStream: ActiveStreamState | null
  streamingMessageIds: Record<string, true>
  isLoadingSessions: boolean
  isLoadingMessages: boolean
  isSending: boolean
  isInitialized: boolean
  error: string | null
  model: string
  pipelineMode: ChatPipelineMode
  wikiWritebackEnabled: boolean
  inputDraftRequest: { id: number; text: string } | null
}

interface ChatActions {
  bootstrapChat: () => Promise<void>
  loadSessions: () => Promise<void>
  loadMessages: (sessionId: string) => Promise<void>
  createSession: (title?: string) => Promise<ChatSession | null>
  renameSession: (sessionId: string, title: string) => Promise<boolean>
  deleteSession: (sessionId: string) => Promise<boolean>
  selectSession: (sessionId: string) => Promise<void>
  sendMessage: (input: string | RichInputSubmitPayload, options?: { source?: 'home' | 'chat' }) => Promise<void>
  retryLastAssistantMessage: () => Promise<void>
  cancelActiveStream: () => Promise<void>
  approveToolCall: (approval: ChatToolApproval, options?: { remember?: boolean }) => Promise<boolean>
  rejectToolCall: (approval: ChatToolApproval, reason?: string) => Promise<boolean>
  setModel: (model: string) => Promise<boolean>
  setPipelineMode: (mode: ChatPipelineMode) => void
  setWikiWritebackEnabled: (enabled: boolean) => void
  setInputDraft: (text: string) => void
  applyChatStreamEvent: (event: ChatStreamEvent) => void
  subscribeChatStream: (handler?: (event: ChatStreamEvent) => void) => () => void
}

export type PendingChatToolApproval = {
  approval: ChatToolApproval
  inputPreview?: string
  messageId: string
  toolCallId: string
}

function mergeMessage(list: ChatMessage[], message: ChatMessage): ChatMessage[] {
  const idx = list.findIndex((item) => item.id === message.id)
  if (idx < 0) {
    return [...list, message]
  }
  const next = [...list]
  next[idx] = message
  return next
}

function appendMessageIfMissing(list: ChatMessage[], message: ChatMessage): ChatMessage[] {
  return list.some((item) => item.id === message.id) ? list : [...list, message]
}

function makeStreamingAssistantMessage(sessionId: string, messageId: string, timestamp: number): ChatMessage {
  return {
    id: messageId,
    sessionId,
    role: 'assistant',
    parts: [],
    status: 'streaming',
    createdAt: timestamp,
    updatedAt: timestamp,
  }
}

function readPiTextDelta(event: PiAgentStreamEvent): {
  partType: 'text' | 'thinking'
  delta: string
} | null {
  if (event.type !== 'message_update') return null
  const type = event.assistantMessageEvent.type
  if (type !== 'text_delta' && type !== 'thinking_delta') return null
  const delta = typeof event.assistantMessageEvent.delta === 'string' ? event.assistantMessageEvent.delta : ''
  if (!delta) return null
  return {
    delta,
    partType: type === 'thinking_delta' ? 'thinking' : 'text',
  }
}

function mergeAssistantTextDelta(
  list: ChatMessage[],
  sessionId: string,
  messageId: string,
  timestamp: number,
  delta: { partType: 'text' | 'thinking'; delta: string },
): ChatMessage[] {
  const idx = list.findIndex((item) => item.id === messageId)
  const target = idx >= 0 ? list[idx] : makeStreamingAssistantMessage(sessionId, messageId, timestamp)
  const updated: ChatMessage = {
    ...target,
    status: 'streaming',
    parts: appendAssistantTextDelta(target.parts, delta.delta, delta.partType),
    updatedAt: timestamp,
  }
  if (idx < 0) return [...list, updated]
  const next = [...list]
  next[idx] = updated
  return next
}

function withoutRecordKey<T>(record: Record<string, T>, key: string): Record<string, T> {
  if (!(key in record)) return record
  const next = { ...record }
  delete next[key]
  return next
}

function isAnyStreaming(record: Record<string, true>): boolean {
  return Object.keys(record).length > 0
}

function updateApprovalStatusInMessages(
  messages: ChatMessage[],
  approval: ChatToolApproval,
  status: ChatToolApproval['status'],
  output?: string,
): ChatMessage[] {
  return messages.map((message) => ({
    ...message,
    parts: message.parts.map((part) => {
      if (part.type !== 'tool' || part.toolCallId !== approval.toolCallId) return part
      return {
        ...part,
        approval: {
          ...(part.approval ?? approval),
          status,
        },
        output: output ?? part.output,
        status: status === 'rejected' ? 'done' : part.status,
      }
    }),
  }))
}

function findInputDocumentPart(message: ChatMessage): RichInputDocument | null {
  const part = message.parts.find((item) => item.type === 'input_document')
  return part?.type === 'input_document' ? part.document : null
}

function payloadFromUserMessage(message: ChatMessage): string | RichInputSubmitPayload | null {
  const textPart = message.parts.find((part) => part.type === 'text')
  if (!textPart || !('text' in textPart)) return null

  const document = findInputDocumentPart(message)
  if (!document) return textPart.text

  const skills = new Map<string, SkillMention>()
  for (const node of document.nodes) {
    if (node.type === 'skill') {
      skills.set(node.slug, {
        slug: node.slug,
        name: node.name,
        description: node.description,
      })
    }
  }

  return {
    text: textPart.text,
    skills: Array.from(skills.values()),
    document,
  }
}

export const useChatStore = create<ChatState & ChatActions>((set, get) => {
  const upsertSession = (sessions: ChatSession[], session: ChatSession): ChatSession[] => {
    const idx = sessions.findIndex((item) => item.id === session.id)
    const next = idx < 0 ? [...sessions, session] : sessions.map((item) => (item.id === session.id ? session : item))
    return next.sort((a, b) => b.lastMessageAt - a.lastMessageAt)
  }

  const applyStreamEvent = (event: ChatStreamEvent) => {
    set((state) => {
      const messages = state.messagesBySession[event.sessionId] ?? []

      if (event.kind === 'chat.stream.started') {
        const e = event as ChatStreamEvent<'chat.stream.started'>
        return {
          sessions: upsertSession(state.sessions, e.payload.session),
          currentSessionId: e.payload.session.id,
          messagesBySession: {
            ...state.messagesBySession,
            [event.sessionId]: mergeMessage(
              mergeMessage(messages, e.payload.userMessage),
              e.payload.assistantMessage,
            ),
          },
          activeStream: {
            streamId: event.streamId,
            sessionId: event.sessionId,
            messageId: event.messageId,
          },
          streamingMessageIds: {
            ...state.streamingMessageIds,
            [event.messageId]: true,
          },
          isSending: true,
          error: null,
        }
      }

      if (event.kind === 'chat.pi.event') {
        const e = event as ChatStreamEvent<'chat.pi.event'>
        if (e.payload.message) {
          return {
            messagesBySession: {
              ...state.messagesBySession,
              [event.sessionId]: mergeMessage(messages, e.payload.message),
            },
            isSending: true,
          }
        }
        const textDelta = readPiTextDelta(e.payload.event)
        if (textDelta) {
          return {
            messagesBySession: {
              ...state.messagesBySession,
              [event.sessionId]: mergeAssistantTextDelta(
                messages,
                event.sessionId,
                event.messageId,
                event.timestamp,
                textDelta,
              ),
            },
            isSending: true,
          }
        }
        return {
          isSending: true,
        }
      }

      if (event.kind === 'chat.stream.completed') {
        const e = event as ChatStreamEvent<'chat.stream.completed'>
        const streamingMessageIds = withoutRecordKey(state.streamingMessageIds, event.messageId)
        const message = {
          ...e.payload.message,
          parts: removeToolResultThinkingPlaceholders(e.payload.message.parts),
        }
        return {
          messagesBySession: {
            ...state.messagesBySession,
            [event.sessionId]: mergeMessage(messages, message),
          },
          activeStream: state.activeStream?.streamId === event.streamId ? null : state.activeStream,
          streamingMessageIds,
          isSending: isAnyStreaming(streamingMessageIds),
          error: state.error,
        }
      }

      if (event.kind === 'chat.stream.error') {
        const e = event as ChatStreamEvent<'chat.stream.error'>
        const streamingMessageIds = withoutRecordKey(state.streamingMessageIds, event.messageId)
        const message = {
          ...e.payload.message,
          parts: removeToolResultThinkingPlaceholders(e.payload.message.parts),
        }
        return {
          messagesBySession: {
            ...state.messagesBySession,
            [event.sessionId]: mergeMessage(messages, message),
          },
          activeStream: state.activeStream?.streamId === event.streamId ? null : state.activeStream,
          streamingMessageIds,
          isSending: isAnyStreaming(streamingMessageIds),
        }
      }

      if (event.kind === 'chat.stream.cancelled') {
        const e = event as ChatStreamEvent<'chat.stream.cancelled'>
        const streamingMessageIds = withoutRecordKey(state.streamingMessageIds, event.messageId)
        const message = {
          ...e.payload.message,
          parts: removeToolResultThinkingPlaceholders(e.payload.message.parts),
        }
        return {
          messagesBySession: {
            ...state.messagesBySession,
            [event.sessionId]: mergeMessage(messages, message),
          },
          activeStream: state.activeStream?.streamId === event.streamId ? null : state.activeStream,
          streamingMessageIds,
          isSending: isAnyStreaming(streamingMessageIds),
        }
      }

      return {}
    })
  }

  return {
    sessions: [],
    currentSessionId: null,
    messagesBySession: {},
    activeStream: null,
    streamingMessageIds: {},
    isLoadingSessions: false,
    isLoadingMessages: false,
    isSending: false,
    isInitialized: false,
    error: null,
    model: '',
    pipelineMode: 'default',
    wikiWritebackEnabled: true,
    inputDraftRequest: null,

    applyChatStreamEvent: (event) => {
      applyStreamEvent(event)
    },

    bootstrapChat: async () => {
      const api = window.workbench
      if (!api) return
      if (get().isInitialized) return
      if (bootstrapPromise) {
        await bootstrapPromise
        return
      }

      bootstrapPromise = (async () => {
        if (get().isInitialized) return

        if (!releaseSettingsChangedSubscription && api.onSettingsChanged) {
          releaseSettingsChangedSubscription = api.onSettingsChanged((payload: SettingsChangedPayload) => {
            if (!payload.chatModel) return
            set({ model: payload.chatModel.model })
          })
        }

        await get().loadSessions()

        const settingsResult = await api.getChatModelSettings()
        if (settingsResult.ok) {
          set({ model: settingsResult.data.settings.model })
        }

        const { sessions } = get()
        const first = sessions[0]
        if (first) {
          set({ currentSessionId: first.id })
          await get().loadMessages(first.id)
        }

        set({ isInitialized: true })
      })()

      try {
        await bootstrapPromise
      } finally {
        bootstrapPromise = null
      }
    },

    loadSessions: async () => {
      const api = window.workbench
      if (!api) return

      set({ isLoadingSessions: true, error: null })
      try {
        const result = await api.listChatSessions()
        if (!result.ok) {
          set({ isLoadingSessions: false, error: getErrorMessage(result.error, '加载会话失败') })
          return
        }

        set((state) => {
          const sessions = result.data.sessions.sort((a, b) => b.lastMessageAt - a.lastMessageAt)
          const currentSessionId = state.currentSessionId && sessions.some((item) => item.id === state.currentSessionId)
            ? state.currentSessionId
            : (sessions[0]?.id ?? null)

          return {
            sessions,
            currentSessionId,
            isLoadingSessions: false,
            error: null,
          }
        })
      } catch (error) {
        set({
          isLoadingSessions: false,
          error: getCaughtErrorMessage(error, '加载会话失败'),
        })
      }
    },

    loadMessages: async (sessionId: string) => {
      const api = window.workbench
      if (!api) return

      set({ isLoadingMessages: true, error: null })
      try {
        const result = await api.listChatMessages({ sessionId })
        if (!result.ok) {
          set({ isLoadingMessages: false, error: getErrorMessage(result.error, '加载消息失败') })
          return
        }

        set((state) => {
          let streamingMessageIds = state.streamingMessageIds
          for (const message of result.data.messages) {
            if (message.status !== 'streaming') {
              streamingMessageIds = withoutRecordKey(streamingMessageIds, message.id)
            }
          }
          const activeStream = state.activeStream
            && state.activeStream.sessionId === sessionId
            && !streamingMessageIds[state.activeStream.messageId]
            ? null
            : state.activeStream

          return {
            messagesBySession: {
              ...state.messagesBySession,
              [sessionId]: result.data.messages,
            },
            activeStream,
            streamingMessageIds,
            isSending: isAnyStreaming(streamingMessageIds),
            isLoadingMessages: false,
            error: null,
          }
        })
      } catch (error) {
        set({
          isLoadingMessages: false,
          error: getCaughtErrorMessage(error, '加载消息失败'),
        })
      }
    },

    createSession: async (title?: string) => {
      const api = window.workbench
      if (!api) return null

      const result = await api.createChatSession(title ? { title } : undefined)
      if (!result.ok) {
        set({ error: getErrorMessage(result.error, '创建会话失败') })
        return null
      }

      const session = result.data.session
      set((state) => ({
        sessions: upsertSession(state.sessions, session),
        currentSessionId: session.id,
        error: null,
      }))
      return session
    },

    renameSession: async (sessionId: string, title: string) => {
      const api = window.workbench
      if (!api) return false

      const nextTitle = title.trim()
      if (!nextTitle) return false

      const result = await api.renameChatSession({ sessionId, title: nextTitle })
      if (!result.ok) {
        set({ error: getErrorMessage(result.error, '重命名失败') })
        return false
      }

      set((state) => ({
        sessions: upsertSession(state.sessions, result.data.session),
        error: null,
      }))
      return true
    },

    deleteSession: async (sessionId: string) => {
      const api = window.workbench
      if (!api) return false

      const result = await api.deleteChatSession({ sessionId })
      if (!result.ok) {
        set({ error: getErrorMessage(result.error, '删除会话失败') })
        return false
      }

      set((state) => {
        const nextSessions = state.sessions.filter((item) => item.id !== sessionId)
        const nextCurrent = state.currentSessionId === sessionId ? (nextSessions[0]?.id ?? null) : state.currentSessionId
        const nextMessages = { ...state.messagesBySession }
        delete nextMessages[sessionId]

        return {
          sessions: nextSessions,
          currentSessionId: nextCurrent,
          messagesBySession: nextMessages,
          error: null,
        }
      })

      const nextCurrent = get().currentSessionId
      if (nextCurrent && !get().messagesBySession[nextCurrent]) {
        await get().loadMessages(nextCurrent)
      }

      return true
    },

    selectSession: async (sessionId: string) => {
      set({ currentSessionId: sessionId, error: null })
      if (!get().messagesBySession[sessionId]) {
        await get().loadMessages(sessionId)
      }
    },

    sendMessage: async (input: string | RichInputSubmitPayload, options) => {
      const api = window.workbench
      if (!api) return

      const payload = typeof input === 'string'
        ? { text: input, skills: [], document: { version: 1 as const, nodes: [{ type: 'text' as const, text: input }] } }
        : input
      const content = payload.text.trim()
      if (!content) return
      const source = options?.source ?? 'chat'

      if (source === 'home') {
        await useTabStore.getState().handleSidebarClick('chat')
      }

      if (!get().isInitialized) {
        await get().bootstrapChat()
      }

      const activeModel = get().model.trim()
      if (!activeModel) {
        const modelError = '聊天模型未配置，请先到设置页填写模型 ID。'
        set({ error: modelError })
        const sid = get().currentSessionId
        if (sid) {
          set((state) => {
            const messages = state.messagesBySession[sid] ?? []
            return {
              messagesBySession: {
                ...state.messagesBySession,
                [sid]: [...messages, makeErrorMessage(modelError)],
              },
            }
          })
        }
        return
      }

      // Home page always starts a new session; chat page reuses current
      const existingSessionId = options?.source === 'home' ? null : get().currentSessionId
      const sessionId = existingSessionId ?? (await get().createSession())?.id ?? null
      if (!sessionId) {
        set((state) => {
          const sid = state.currentSessionId
          if (!sid) return {}
          const messages = state.messagesBySession[sid] ?? []
          return {
            messagesBySession: {
              ...state.messagesBySession,
              [sid]: [...messages, makeErrorMessage('无法创建会话')],
            },
          }
        })
        return
      }

      set({ isSending: true })
      logger.info({
        source,
        sessionId,
        model: get().model,
        messageLength: content.length,
      }, 'chat.send.request')

      const result = await api.startChatStream({
        sessionId,
        message: content,
        selectedSkills: payload.skills,
        inputDocument: payload.document,
        thinkingEnabled: payload.thinkingEnabled === true,
        model: activeModel,
        mode: get().pipelineMode,
        wikiWriteback: get().pipelineMode === 'wiki' ? get().wikiWritebackEnabled : undefined,
      })

      if (existingSessionId === null) {
        await get().loadSessions()
      }

      if (!result.ok) {
        const errorMsg = getErrorMessage(result.error, '发送失败')
        logger.error({
          source,
          sessionId,
          model: get().model,
          error: errorMsg,
        }, 'chat.send.failed')
        set((state) => {
          const sid = sessionId
          const messages = state.messagesBySession[sid] ?? []
          return {
            isSending: false,
            messagesBySession: {
              ...state.messagesBySession,
              [sid]: [...messages, makeErrorMessage(errorMsg)],
            },
          }
        })
        return
      }

      set((state) => ({
        sessions: upsertSession(state.sessions, result.data.session),
        currentSessionId: result.data.session.id,
        messagesBySession: {
          ...state.messagesBySession,
          [result.data.session.id]: appendMessageIfMissing(
            appendMessageIfMissing(state.messagesBySession[result.data.session.id] ?? [], result.data.userMessage),
            result.data.assistantMessage,
          ),
        },
        activeStream: {
          streamId: result.data.streamId,
          sessionId: result.data.session.id,
          messageId: result.data.assistantMessage.id,
        },
        streamingMessageIds: {
          ...state.streamingMessageIds,
          [result.data.assistantMessage.id]: true,
        },
        isSending: true,
      }))
      logger.info({
        source,
        sessionId: result.data.session.id,
        streamId: result.data.streamId,
        model: get().model,
        mode: get().pipelineMode,
        debugLogPath: result.data.debugLogPath,
      }, 'chat.send.started')
    },

    retryLastAssistantMessage: async () => {
      const currentSessionId = get().currentSessionId
      if (!currentSessionId) return

      const messages = get().messagesBySession[currentSessionId] ?? []
      const lastUser = [...messages].reverse().find((item) => item.role === 'user')
      if (!lastUser) return

      const retryPayload = payloadFromUserMessage(lastUser)
      if (!retryPayload) return

      await get().sendMessage(retryPayload, { source: 'chat' })
    },

    approveToolCall: async (approval, options) => {
      const streamId = get().activeStream?.streamId
      const api = window.workbench
      if (!streamId || !api) return false
      const result = await api.approveChatToolCall({
        approvalId: approval.approvalId,
        remember: options?.remember === true,
        streamId,
        toolCallId: approval.toolCallId,
      })
      if (!result.ok) {
        logger.error({ error: getErrorMessage(result.error, '授权失败') }, 'chat.tool.approve.failed')
        return false
      }
      if (result.data.success) {
        const sessionId = get().activeStream?.sessionId
        if (sessionId) {
          set((state) => ({
            messagesBySession: {
              ...state.messagesBySession,
              [sessionId]: updateApprovalStatusInMessages(state.messagesBySession[sessionId] ?? [], approval, 'approved'),
            },
          }))
        }
      }
      return result.data.success
    },

    rejectToolCall: async (approval, reason) => {
      const streamId = get().activeStream?.streamId
      const api = window.workbench
      if (!streamId || !api) return false
      const result = await api.rejectChatToolCall({
        approvalId: approval.approvalId,
        reason,
        streamId,
        toolCallId: approval.toolCallId,
      })
      if (!result.ok) {
        logger.error({ error: getErrorMessage(result.error, '拒绝失败') }, 'chat.tool.reject.failed')
        return false
      }
      if (result.data.success) {
        const sessionId = get().activeStream?.sessionId
        if (sessionId) {
          set((state) => ({
            messagesBySession: {
              ...state.messagesBySession,
              [sessionId]: updateApprovalStatusInMessages(
                state.messagesBySession[sessionId] ?? [],
                approval,
                'rejected',
                reason?.trim() || '已拒绝执行工具。',
              ),
            },
          }))
        }
      }
      return result.data.success
    },

    cancelActiveStream: async () => {
      const api = window.workbench
      if (!api) return

      const active = get().activeStream
      if (!active) return

      const result = await api.cancelChatStream({ streamId: active.streamId })
      if (!result.ok) {
        set({ error: getErrorMessage(result.error, '取消失败') })
        return
      }

      if (!result.data.success) {
        const streamingMessageIds = withoutRecordKey(get().streamingMessageIds, active.messageId)
        set((state) => ({
          isSending: isAnyStreaming(streamingMessageIds),
          activeStream: state.activeStream?.streamId === active.streamId ? null : state.activeStream,
          streamingMessageIds,
          error: '当前没有可取消的会话流',
        }))
      }
    },

    setModel: async (model: string) => {
      const api = window.workbench
      if (!api) return false

      const next = model.trim()
      if (!next) return false

      const result = await api.saveChatModelSettings({ model: next })
      if (!result.ok) {
        set({ error: getErrorMessage(result.error, '更新模型失败') })
        return false
      }

      set({ model: result.data.settings.model, error: null })
      return true
    },

    setPipelineMode: (mode) => {
      set({ pipelineMode: mode })
    },

    setWikiWritebackEnabled: (enabled) => {
      set({ wikiWritebackEnabled: enabled })
    },

    setInputDraft: (text) => {
      set({ inputDraftRequest: { id: Date.now(), text } })
    },

    subscribeChatStream: (handler) => {
      const api = window.workbench
      if (!api?.onChatStreamEvent) return () => {}
      return api.onChatStreamEvent(handler ?? ((event) => get().applyChatStreamEvent(event)))
    },
  }
})

export const selectChatSessions = (s: ChatState & ChatActions) => s.sessions
export const selectCurrentChatSessionId = (s: ChatState & ChatActions) => s.currentSessionId
const EMPTY_MESSAGES: ChatMessage[] = []
const EMPTY_MESSAGE_IDS: string[] = []
const messageIdsCache = new WeakMap<ChatMessage[], string[]>()
const messageByIdCache = new WeakMap<ChatMessage[], Map<string, ChatMessage>>()

function getMessageIds(messages: ChatMessage[]): string[] {
  const cached = messageIdsCache.get(messages)
  if (cached) return cached

  const ids = messages.map((message) => message.id)
  messageIdsCache.set(messages, ids)
  return ids
}

function getMessageById(messages: ChatMessage[], messageId: string): ChatMessage | null {
  let cached = messageByIdCache.get(messages)
  if (!cached) {
    cached = new Map(messages.map((message) => [message.id, message]))
    messageByIdCache.set(messages, cached)
  }

  return cached.get(messageId) ?? null
}

export const selectCurrentChatMessages = (s: ChatState & ChatActions) =>
  s.currentSessionId ? (s.messagesBySession[s.currentSessionId] ?? EMPTY_MESSAGES) : EMPTY_MESSAGES
export const selectCurrentChatMessageIds = (s: ChatState & ChatActions) =>
  s.currentSessionId ? getMessageIds(s.messagesBySession[s.currentSessionId] ?? EMPTY_MESSAGES) : EMPTY_MESSAGE_IDS
export const selectCurrentPendingChatToolApproval = (s: ChatState & ChatActions): PendingChatToolApproval | null => {
  const active = s.activeStream
  if (!active || active.sessionId !== s.currentSessionId) return null

  const message = getMessageById(s.messagesBySession[active.sessionId] ?? EMPTY_MESSAGES, active.messageId)
  if (!message || message.status !== 'streaming') return null

  for (let partIndex = message.parts.length - 1; partIndex >= 0; partIndex -= 1) {
    const part = message.parts[partIndex]
    if (part.type === 'tool' && part.approval?.status === 'pending') {
      return {
        approval: part.approval,
        inputPreview: part.input,
        messageId: message.id,
        toolCallId: part.toolCallId,
      }
    }
  }
  return null
}
export const selectCurrentMessagesUpdatedAt = (s: ChatState & ChatActions) => {
  if (!s.currentSessionId) return 0
  const messages = s.messagesBySession[s.currentSessionId] ?? EMPTY_MESSAGES
  return messages.reduce((latest, message) => Math.max(latest, message.updatedAt), 0)
}
export const selectChatMessageById = (sessionId: string | null, messageId: string) => (s: ChatState & ChatActions) =>
  sessionId ? getMessageById(s.messagesBySession[sessionId] ?? EMPTY_MESSAGES, messageId) : null
export const selectIsChatMessageStreaming = (messageId: string) => (s: ChatState & ChatActions) =>
  Boolean(s.streamingMessageIds[messageId])
export const selectChatIsSending = (s: ChatState & ChatActions) => s.isSending
export const selectChatPipelineMode = (s: ChatState & ChatActions) => s.pipelineMode
export const selectWikiWritebackEnabled = (s: ChatState & ChatActions) => s.wikiWritebackEnabled
