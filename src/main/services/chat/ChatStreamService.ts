import type { App } from 'electron'
import { randomUUID } from 'node:crypto'
import { streamText } from 'ai'
import { createOpenAI } from '@ai-sdk/openai'
import type {
  ChatMessage,
  ChatSession,
  ChatStreamEvent,
  ChatStreamEventKind,
  ChatStreamEventPayloadMap,
  StartChatStreamInput,
} from '@/shared/ipc'
import { loadChatModelSettings, loadProviderSettings, loadProviderToken } from '../preferences/PreferenceService'
import { ChatMessageService } from './ChatMessageService'
import { ChatSessionService } from './ChatSessionService'

export type EmitChatStreamEvent = (event: ChatStreamEvent) => void

type ActiveChatStream = {
  streamId: string
  sessionId: string
  messageId: string
  controller: AbortController
  seq: number
  clientViewId?: string
}

function toSafeError(error: unknown): { code: string; message: string } {
  if (error instanceof Error) {
    return {
      code: 'CHAT_STREAM_FAILED',
      message: error.message,
    }
  }

  return {
    code: 'CHAT_STREAM_FAILED',
    message: 'Unknown stream error',
  }
}

export class ChatStreamService {
  private readonly sessionService = new ChatSessionService()
  private readonly messageService = new ChatMessageService()
  private readonly activeStreams = new Map<string, ActiveChatStream>()

  constructor(
    private readonly app: App,
    private readonly emitEvent: EmitChatStreamEvent,
  ) {}

  private emit<K extends ChatStreamEventKind>(
    active: ActiveChatStream,
    kind: K,
    stage: ChatStreamEvent['stage'],
    payload: ChatStreamEventPayloadMap[K],
  ): void {
    active.seq += 1
    const event: ChatStreamEvent<K> = {
      eventId: randomUUID(),
      streamId: active.streamId,
      sessionId: active.sessionId,
      messageId: active.messageId,
      seq: active.seq,
      stage,
      kind,
      version: 1,
      timestamp: Date.now(),
      clientViewId: active.clientViewId,
      payload,
    }

    this.emitEvent(event)
  }

  private ensureSession(sessionId?: string): ChatSession {
    if (!sessionId) {
      return this.sessionService.createSession()
    }

    const existing = this.sessionService.getSession(sessionId)
    if (existing) return existing

    return this.sessionService.createSession()
  }

  async startStream(input: StartChatStreamInput): Promise<{
    streamId: string
    session: ChatSession
    userMessage: ChatMessage
    assistantMessage: ChatMessage
  }> {
    const message = input.message.trim()
    if (!message) {
      throw new Error('Message is required.')
    }

    // Pre-flight checks — fail fast before creating any stream state
    const provider = loadProviderSettings(this.app)
    const token = loadProviderToken(this.app)

    if (!provider.baseUrl) {
      throw new Error('Provider base URL is not configured.')
    }
    if (!token) {
      throw new Error('Provider token is not configured.')
    }

    const session = this.ensureSession(input.sessionId)
    const now = Date.now()

    const userMessage = this.messageService.createMessage({
      sessionId: session.id,
      role: 'user',
      parts: [{ type: 'text', text: message }],
      status: 'done',
    })

    const assistantMessage = this.messageService.createMessage({
      sessionId: session.id,
      role: 'assistant',
      parts: [{ type: 'text', text: '' }],
      status: 'streaming',
    })

    this.sessionService.touchSession(session.id, now)

    const streamId = randomUUID()
    const active: ActiveChatStream = {
      streamId,
      sessionId: session.id,
      messageId: assistantMessage.id,
      controller: new AbortController(),
      seq: 0,
      clientViewId: input.clientViewId,
    }

    this.activeStreams.set(streamId, active)

    this.emit(active, 'chat.stream.started', 'start', {
      session,
      userMessage,
      assistantMessage,
    })

    void this.runModelStream(active, session.id, message, input.model)

    return {
      streamId,
      session,
      userMessage,
      assistantMessage,
    }
  }

  cancelStream(streamId: string): boolean {
    const active = this.activeStreams.get(streamId)
    if (!active) {
      return false
    }

    active.controller.abort('user_cancelled')
    return true
  }

  private async runModelStream(
    active: ActiveChatStream,
    sessionId: string,
    userText: string,
    requestedModel?: string,
  ): Promise<void> {
    try {
      const modelId = requestedModel?.trim() || loadChatModelSettings(this.app).model || 'gpt-4o-mini'
      const provider = loadProviderSettings(this.app)
      const token = loadProviderToken(this.app)

      // These should already be validated in startStream, but guard against
      // state changes between startStream and runModelStream firing
      if (!provider.baseUrl) {
        throw new Error('Provider base URL is not configured.')
      }
      if (!token) {
        throw new Error('Provider token is not configured.')
      }

      const openai = createOpenAI({
        baseURL: provider.baseUrl,
        apiKey: token,
      })

      const result = streamText({
        model: openai(modelId),
        prompt: userText,
        abortSignal: active.controller.signal,
      })

      let accumulatedText = ''

      for await (const delta of result.textStream) {
        if (!delta) continue
        accumulatedText += delta
        this.messageService.appendTextDelta(active.messageId, delta, 'text')
        this.emit(active, 'chat.stream.delta', 'update', {
          partType: 'text',
          delta,
          fullText: accumulatedText,
        })
      }

      const usage = await result.usage
      this.emit(active, 'chat.stream.meta', 'update', {
        model: modelId,
        usage: usage
          ? {
              inputTokens: usage.promptTokens,
              outputTokens: usage.completionTokens,
              totalTokens: usage.totalTokens,
            }
          : undefined,
      })

      const finalMessage = this.messageService.markDone(active.messageId)
      if (!finalMessage) {
        throw new Error('Assistant message not found after stream.')
      }

      this.sessionService.touchSession(sessionId)
      this.emit(active, 'chat.stream.completed', 'complete', {
        message: finalMessage,
        finishReason: 'stop',
      })
    } catch (error) {
      if (active.controller.signal.aborted) {
        const cancelledMessage = this.messageService.markCancelled(active.messageId)
        if (cancelledMessage) {
          this.emit(active, 'chat.stream.cancelled', 'complete', {
            message: cancelledMessage,
          })
        }
      } else {
        const safeError = toSafeError(error)
        const errorMessage = this.messageService.markError(active.messageId, safeError.code, safeError.message)

        if (errorMessage) {
          this.emit(active, 'chat.stream.error', 'complete', {
            message: errorMessage,
            error: {
              code: safeError.code,
              message: safeError.message,
            },
          })
        }
      }
    } finally {
      this.activeStreams.delete(active.streamId)
    }
  }
}
