import type { App } from 'electron'
import { randomUUID } from 'node:crypto'
import type {
  AgentStreamEventPayloadMap,
  AgentCitation,
  ChatMessage,
  ChatMessagePart,
  ChatMessageToolPart,
  ChatPipelineMode,
  ChatSession,
  ChatStreamEvent,
  ChatStreamEventKind,
  ChatStreamEventPayloadMap,
  StartChatStreamInput,
} from '@/shared/ipc'
import { loadChatModelSettings } from '../preferences/PreferenceService'
import { ChatMessageService } from './ChatMessageService'
import { ChatSessionService, DEFAULT_CHAT_SESSION_TITLE } from './ChatSessionService'
import { getLogger } from '../logging/LoggerService'
import { resolvePipeline } from './pipelines'

export type EmitChatStreamEvent = (event: ChatStreamEvent) => void

const MAX_CONTEXT_MESSAGES = 24
const MAX_LOG_MESSAGE_CHARS = 4000

type ChatModelMessage = {
  role: 'system' | 'user' | 'assistant'
  content: string
}

type AgentToolEventPayload =
  | AgentStreamEventPayloadMap['agent.query.tool.start']
  | AgentStreamEventPayloadMap['agent.query.tool.delta']
  | AgentStreamEventPayloadMap['agent.query.tool.complete']
  | AgentStreamEventPayloadMap['agent.query.tool.error']

type ActiveChatStream = {
  streamId: string
  sessionId: string
  messageId: string
  controller: AbortController
  seq: number
  cancelled: boolean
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

function toModelMessage(message: ChatMessage): ChatModelMessage | null {
  if (message.status !== 'done') {
    return null
  }

  if (message.role !== 'system' && message.role !== 'user' && message.role !== 'assistant') {
    return null
  }

  const content = message.parts
    .map((part) => (part.type === 'text' ? part.text : ''))
    .join('')

  if (!content.trim()) {
    return null
  }

  return {
    role: message.role,
    content,
  }
}

function toLoggableModelMessages(messages: ChatModelMessage[]): Array<{ role: ChatModelMessage['role']; content: string }> {
  return messages.map((message) => {
    const raw = typeof message.content === 'string' ? message.content : JSON.stringify(message.content)
    const content = raw.length > MAX_LOG_MESSAGE_CHARS
      ? `${raw.slice(0, MAX_LOG_MESSAGE_CHARS)}…`
      : raw
    return {
      role: message.role,
      content,
    }
  })
}

function pickLatestUserQuestion(messages: ChatModelMessage[]): string {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const message = messages[i]
    if (message.role !== 'user') continue
    if (typeof message.content === 'string' && message.content.trim()) {
      return message.content.trim()
    }
    return JSON.stringify(message.content)
  }
  return ''
}

function isFirstConversationTurn(messages: ChatModelMessage[]): boolean {
  return messages.filter((message) => message.role === 'user' || message.role === 'assistant').length === 1
}

function deriveSessionTitleFromQuestion(question: string): string {
  const normalized = question
    .replace(/\s+/g, ' ')
    .replace(/^["'“”‘’「」『』]+|["'“”‘’「」『』。.!?！？:：,，;；]+$/g, '')
    .trim()

  if (!normalized) return DEFAULT_CHAT_SESSION_TITLE
  return normalized.length > 18 ? `${normalized.slice(0, 18)}…` : normalized
}

function upsertToolPart(
  parts: ChatMessagePart[],
  nextPart: ChatMessageToolPart,
): ChatMessagePart[] {
  const next = [...parts]
  const targetIndex = next.findIndex(
    (part): part is ChatMessageToolPart =>
      part.type === 'tool' && part.toolCallId === nextPart.toolCallId,
  )
  if (targetIndex >= 0) {
    const existing = next[targetIndex] as ChatMessageToolPart
    next[targetIndex] = {
      ...existing,
      ...nextPart,
      input: nextPart.input ?? existing.input,
      output: nextPart.output ?? existing.output,
    }
    return next
  }
  next.push(nextPart)
  return next
}

function readAgentToolPayload(payload: AgentToolEventPayload): {
  toolCallId: string
  toolName: string
  input?: string
  output?: string
  errorMessage?: string
} | null {
  const toolCallId = payload.toolCallId
  const toolName = payload.toolName
  if (!toolCallId || !toolName) return null
  const input = payload.inputPreview
  const output = 'outputPreview' in payload ? payload.outputPreview : undefined
  const errorMessage = 'error' in payload ? payload.error.message : undefined
  return { toolCallId, toolName, input, output, errorMessage }
}

function toCitationPart(citation: AgentCitation): Extract<ChatMessagePart, { type: 'citation' }> {
  const title = citation.documentName ?? citation.documentId
  return {
    type: 'citation',
    title,
    documentId: citation.documentId,
    documentName: citation.documentName,
    startOffset: citation.startOffset,
    endOffset: citation.endOffset,
    offsetScope: citation.offsetScope,
    page: citation.page,
    paragraph: citation.paragraph,
    quote: citation.quote,
  }
}

export class ChatStreamService {
  private readonly sessionService = new ChatSessionService()
  private readonly messageService = new ChatMessageService()
  private readonly activeStreams = new Map<string, ActiveChatStream>()
  private readonly logger = getLogger('chat.stream')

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
    if (active.cancelled && kind !== 'chat.stream.cancelled') {
      return
    }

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

  private applyToolPart(active: ActiveChatStream, toolPart: ChatMessageToolPart): void {
    const message = this.messageService.getMessage(active.messageId)
    if (!message) return
    const nextParts = upsertToolPart(message.parts, toolPart)
    this.messageService.updateMessageParts(active.messageId, nextParts, 'streaming')
    this.emit(active, 'chat.stream.tool', 'update', {
      toolCallId: toolPart.toolCallId,
      toolName: toolPart.toolName,
      status: toolPart.status,
      input: toolPart.input,
      output: toolPart.output,
    })
  }

  private buildContextMessages(sessionId: string): ChatModelMessage[] {
    const persistedMessages = this.messageService.listMessages(sessionId)
    const modelMessages = persistedMessages
      .map(toModelMessage)
      .filter((message): message is ChatModelMessage => message !== null)

    const systemMessages = modelMessages.filter((message) => message.role === 'system')
    const conversationMessages = modelMessages.filter((message) => message.role !== 'system')
    const trimmedConversation = conversationMessages.slice(-MAX_CONTEXT_MESSAGES)

    return [...systemMessages, ...trimmedConversation]
  }

  private maybeUpdateFirstTurnTitle(
    active: ActiveChatStream,
    sessionId: string,
    contextMessages: ChatModelMessage[],
  ): void {
    if (!isFirstConversationTurn(contextMessages)) return

    const currentSession = this.sessionService.getSession(sessionId)
    if (!currentSession || currentSession.titleSource !== 'auto') return
    if (currentSession.title.trim() !== DEFAULT_CHAT_SESSION_TITLE) return

    const question = pickLatestUserQuestion(contextMessages)
    if (!question) return

    const updatedSession = this.sessionService.updateAutoTitle(sessionId, deriveSessionTitleFromQuestion(question))
    if (!updatedSession || active.cancelled) return

    this.emit(active, 'chat.session.updated', 'update', {
      session: updatedSession,
    })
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

    const requestedModel = input.model?.trim() || loadChatModelSettings(this.app).model
    if (!requestedModel) {
      throw new Error('聊天模型未配置，请先到设置页填写模型 ID。')
    }

    const session = this.ensureSession(input.sessionId)
    const now = Date.now()

    const userMessage = this.messageService.createMessage({
      sessionId: session.id,
      role: 'user',
      parts: [{ type: 'text', text: message }],
      status: 'done',
    })

    const contextMessages = this.buildContextMessages(session.id)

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
      cancelled: false,
      clientViewId: input.clientViewId,
    }

    this.activeStreams.set(streamId, active)
    this.logger.info({
      streamId,
      sessionId: session.id,
      model: requestedModel,
      mode: input.mode ?? 'default',
      wikiWriteback: input.wikiWriteback !== false,
      messageLength: message.length,
      clientViewId: input.clientViewId,
    }, 'stream started')

    this.emit(active, 'chat.stream.started', 'start', {
      session,
      userMessage,
      assistantMessage,
    })

    const mode: ChatPipelineMode = input.mode ?? 'default'
    const wikiWriteback = input.wikiWriteback !== false
    void this.runModelStream(active, session.id, contextMessages, requestedModel, mode, wikiWriteback)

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

    if (active.cancelled) {
      return true
    }

    active.cancelled = true
    const cancelledMessage = this.messageService.markCancelled(active.messageId)
    if (cancelledMessage) {
      this.sessionService.touchSession(active.sessionId)
      this.emit(active, 'chat.stream.cancelled', 'complete', {
        message: cancelledMessage,
      })
    }

    this.activeStreams.delete(streamId)
    active.controller.abort('user_cancelled')
    return true
  }

  private async runModelStream(
    active: ActiveChatStream,
    sessionId: string,
    contextMessages: ChatModelMessage[],
    requestedModel: string,
    mode: ChatPipelineMode,
    wikiWriteback: boolean,
  ): Promise<void> {
    try {
      const modelId = requestedModel
      const question = pickLatestUserQuestion(contextMessages)
      this.logger.info({
        streamId: active.streamId,
        sessionId,
        model: modelId,
        mode,
        wikiWriteback,
        messageCount: contextMessages.length,
        messages: toLoggableModelMessages(contextMessages),
      }, 'model request')
      const runId = `chat:${active.streamId}`

      const pipeline = resolvePipeline(mode)
      const result = await pipeline.execute({
        question,
        contextMessages,
        modelId,
        runId,
        wikiWriteback,
        abortSignal: active.controller.signal,
        onEvent: (event) => {
          if (active.cancelled) return
          if (event.kind === 'agent.query.delta') {
            const delta = String(event.payload.delta ?? '')
            if (!delta) return
            this.messageService.appendTextDelta(active.messageId, delta, 'text')
            this.emit(active, 'chat.stream.delta', 'update', {
              partType: 'text',
              delta,
            })
            return
          }
          if (
            event.kind === 'agent.query.tool.start'
            || event.kind === 'agent.query.tool.delta'
            || event.kind === 'agent.query.tool.complete'
            || event.kind === 'agent.query.tool.error'
          ) {
            this.logger.debug({
              streamId: active.streamId,
              sessionId,
              kind: event.kind,
              payload: event.payload,
            }, 'tool event')
            const parsed = readAgentToolPayload(event.payload)
            if (!parsed) return
            if (event.kind === 'agent.query.tool.start' || event.kind === 'agent.query.tool.delta') {
              this.applyToolPart(active, {
                type: 'tool',
                toolCallId: parsed.toolCallId,
                toolName: parsed.toolName,
                status: 'running',
                input: parsed.input,
              })
              return
            }
            if (event.kind === 'agent.query.tool.complete') {
              this.applyToolPart(active, {
                type: 'tool',
                toolCallId: parsed.toolCallId,
                toolName: parsed.toolName,
                status: 'done',
                input: parsed.input,
                output: parsed.output,
              })
              return
            }
            if (event.kind === 'agent.query.tool.error') {
              this.applyToolPart(active, {
                type: 'tool',
                toolCallId: parsed.toolCallId,
                toolName: parsed.toolName,
                status: 'error',
                input: parsed.input,
                output: parsed.errorMessage ?? 'Tool failed',
              })
            }
          }
        },
      })

      if (active.cancelled) {
        return
      }

      this.emit(active, 'chat.stream.meta', 'update', {
        model: modelId,
      })

      const current = this.messageService.getMessage(active.messageId)
      const hasTextContent = Boolean(
        current?.parts.some((part) => (part.type === 'text' || part.type === 'thinking') && part.text.trim()),
      )
      const normalizedAnswer = result.answer.trim()
      const toolParts = (current?.parts ?? []).filter((part): part is ChatMessageToolPart => part.type === 'tool')
      const toolOnlySummary = (() => {
        if (normalizedAnswer || toolParts.length === 0) return ''
        const lastTool = toolParts[toolParts.length - 1]
        if (lastTool.status === 'error') {
          return `工具 ${lastTool.toolName} 调用失败：${lastTool.output ?? '请展开工具卡片查看详情。'}`
        }
        return `已完成工具 ${lastTool.toolName} 调用。`
      })()

      if (!hasTextContent && (normalizedAnswer || toolOnlySummary)) {
        const visibleText = normalizedAnswer ? result.answer : toolOnlySummary
        this.messageService.updateMessageParts(active.messageId, [{ type: 'text', text: visibleText }], 'streaming')
        this.emit(active, 'chat.stream.delta', 'update', {
          partType: 'text',
          delta: visibleText,
          fullText: visibleText,
        })
      }

      if (Array.isArray(result.citations) && result.citations.length > 0) {
        const latestMessage = this.messageService.getMessage(active.messageId)
        if (latestMessage) {
          const nonCitationParts = latestMessage.parts.filter((part) => part.type !== 'citation')
          const citationParts = result.citations.slice(0, 8).map(toCitationPart)
          this.messageService.updateMessageParts(active.messageId, [...nonCitationParts, ...citationParts], 'streaming')
        }
      }

      const finalMessage = this.messageService.markDone(active.messageId)
      if (!finalMessage) {
        throw new Error('Assistant message not found after stream.')
      }

      this.maybeUpdateFirstTurnTitle(active, sessionId, contextMessages)
      this.sessionService.touchSession(sessionId)
      this.emit(active, 'chat.stream.completed', 'complete', {
        message: finalMessage,
        finishReason: 'stop',
      })
    } catch (error) {
      if (active.controller.signal.aborted) {
        this.logger.info({
          streamId: active.streamId,
          sessionId,
          reason: String(active.controller.signal.reason ?? 'aborted'),
        }, 'stream aborted')
        if (!active.cancelled) {
          active.cancelled = true
        }
        const cancelledMessage = this.messageService.markCancelled(active.messageId)
        if (cancelledMessage && this.activeStreams.has(active.streamId)) {
          this.emit(active, 'chat.stream.cancelled', 'complete', {
            message: cancelledMessage,
          })
        }
      } else {
        const safeError = toSafeError(error)
        this.logger.error({
          streamId: active.streamId,
          sessionId,
          errorCode: safeError.code,
          errorMessage: safeError.message,
        }, 'stream failed')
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
