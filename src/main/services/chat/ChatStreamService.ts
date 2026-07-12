import type { App } from 'electron'
import { randomUUID } from 'node:crypto'
import type { AgentMessage } from '@earendil-works/pi-agent-core'
import type {
  AgentCitation,
  ChatMessage,
  ChatMessagePart,
  ChatPipelineMode,
  ChatSession,
  ChatStreamEvent,
  ChatStreamEventKind,
  ChatStreamEventPayloadMap,
  ChatStreamMutation,
  PiAgentStreamEvent,
  PiToolApprovalRequest,
  StartChatStreamInput,
} from '@/shared/ipc'
import { createAssistantTextDeltaMutation, reduceChatMessageParts } from '@/shared/chatStreamReducer'
import { stringifyPreview } from '@/shared/textPreview'
import { DEFAULT_DOIY_APPROVAL_RUNTIME_POLICY } from '../agent/toolApprovalPolicy'
import { createDefaultToolRegistry } from '../agent/tools'
import { loadChatModelSettings } from '../preferences/PreferenceService'
import { ChatMessageService } from './ChatMessageService'
import { ChatSessionService, DEFAULT_CHAT_SESSION_TITLE } from './ChatSessionService'
import { getLogger } from '../logging/LoggerService'
import type { DoiyActivatedSkillContext } from '../agent/types'
import { buildSkillContextPrompt, expandSkillCommand } from '../skills'
import { classifyChatStreamError } from './streamErrorPolicy'
import { ChatDebugLogService } from './ChatDebugLogService'
import {
  createPipelinePart,
  createUserMessageParts,
  deriveSessionTitleFromQuestion,
  selectedSkillsToActivated,
  summarizePartsForLog,
} from './chatMessageRuntimeAdapters'
import {
  readPiAssistantError,
  toCitationPart,
} from './chatPiRuntimeAdapters'
import {
  failIncompleteToolParts,
  isIncompleteToolPart,
} from './chatStreamIntegrityPolicy'
import { buildToolCallDisplay } from './chatToolDisplay'
import { ChatAgentRuntime } from './ChatAgentRuntime'
import { ChatApprovalCoordinator } from './ChatApprovalCoordinator'
import { ChatOperationService } from './ChatOperationService'
import { ChatStreamPresenter } from './ChatStreamPresenter'
import { ChatTurnLifecycleService } from './ChatTurnLifecycleService'
import { resolvePipeline, type AgentQueryStreamEvent, type ChatModelMessage } from './pipelines'
import type { ActiveChatStream, EmitChatStreamEvent } from './ChatStreamTypes'

function shouldBufferAgentMessage(active: ActiveChatStream, message: unknown): boolean {
  if (active.cancelled || active.controller.signal.aborted) return false
  if (!message || typeof message !== 'object') return true
  const record = message as { role?: unknown; stopReason?: unknown }
  if (record.role === 'assistant' && (record.stopReason === 'aborted' || record.stopReason === 'error')) {
    return false
  }
  return true
}

function summarizeFinalAssistantParts(parts: ChatMessagePart[]): {
  hasTextContent: boolean
  normalizedAnswer: string
  toolCount: number
} {
  const textChunks: string[] = []
  let toolCount = 0
  let hasTextContent = false

  for (const part of parts) {
    if ((part.type === 'text' || part.type === 'thinking') && part.text.trim()) {
      hasTextContent = true
    }
    if (part.type === 'text') {
      textChunks.push(part.text)
      continue
    }
    if (part.type === 'tool') {
      toolCount += 1
    }
  }

  return {
    hasTextContent,
    normalizedAnswer: textChunks.join('').trim(),
    toolCount,
  }
}

function hasVisibleAssistantText(parts: ChatMessagePart[]): boolean {
  return parts.some((part) =>
    (part.type === 'text' || part.type === 'thinking') && part.text.trim().length > 0,
  )
}

function textFromMessageParts(parts: ChatMessagePart[]): string {
  return parts
    .filter((part): part is Extract<ChatMessagePart, { type: 'text' | 'thinking' }> =>
      part.type === 'text' || part.type === 'thinking',
    )
    .map((part) => part.text)
    .join('')
    .trim()
}

function chatMessageToModelMessage(message: ChatMessage): ChatModelMessage | null {
  const content = textFromMessageParts(message.parts)
  if (!content) return null
  if (message.role === 'user') return { role: 'user', content }
  if (message.role === 'assistant') return { role: 'assistant', content }
  if (message.role === 'system') return { role: 'system', content }
  return null
}

function summarizePiMessageSnapshot(message: unknown): Record<string, unknown> | undefined {
  if (!message || typeof message !== 'object' || Array.isArray(message)) return undefined
  const record = message as Record<string, unknown>
  const content = Array.isArray(record.content) ? record.content : []
  return {
    role: record.role,
    stopReason: record.stopReason,
    contentCount: content.length,
    content: content.slice(0, 20).map((item) => {
      if (!item || typeof item !== 'object' || Array.isArray(item)) return { type: typeof item }
      const part = item as Record<string, unknown>
      return {
        type: part.type,
        id: part.id,
        name: part.name,
        textLength: typeof part.text === 'string' ? part.text.length : undefined,
        thinkingLength: typeof part.thinking === 'string' ? part.thinking.length : undefined,
      }
    }),
  }
}

function summarizePiStreamEventForLog(event: PiAgentStreamEvent): unknown {
  if (event.type !== 'message_update') return event
  const assistantEvent = event.assistantMessageEvent
  return {
    type: event.type,
    assistantMessageEvent: {
      type: assistantEvent.type,
      contentIndex: typeof assistantEvent.contentIndex === 'number' ? assistantEvent.contentIndex : undefined,
      deltaLength: typeof assistantEvent.delta === 'string' ? assistantEvent.delta.length : undefined,
    },
    message: summarizePiMessageSnapshot(event.message),
  }
}

function shouldSyncAssistantPartsBeforeEmit(event: PiAgentStreamEvent): boolean {
  return event.type === 'message_end'
    || event.type === 'tool_execution_start'
    || event.type === 'tool_execution_update'
    || event.type === 'tool_execution_end'
    || event.type === 'tool_approval_required'
    || event.type === 'tool_approval_decided'
}

export class ChatStreamService {
  private readonly sessionService = new ChatSessionService()
  private readonly messageService = new ChatMessageService()
  private readonly debugLogService = new ChatDebugLogService()
  private readonly activeStreams = new Map<string, ActiveChatStream>()
  private readonly activeSessionStreams = new Map<string, string>()
  private readonly logger = getLogger('chat.stream')
  private readonly toolRegistry = createDefaultToolRegistry()
  private readonly operationService = new ChatOperationService()
  private readonly runtime: ChatAgentRuntime
  private readonly presenter: ChatStreamPresenter
  private readonly approvalCoordinator: ChatApprovalCoordinator
  private readonly turnLifecycle: ChatTurnLifecycleService

  constructor(
    private readonly app: App,
    private readonly emitEvent: EmitChatStreamEvent,
  ) {
    this.runtime = new ChatAgentRuntime(app, this.debugLogService)
    this.presenter = new ChatStreamPresenter(
      this.messageService,
      this.debugLogService,
    )
    this.approvalCoordinator = new ChatApprovalCoordinator(
      this.presenter,
      this.debugLogService,
      this.operationService,
      (active, event, mutations) => this.emitPiEvent(active, event, mutations),
    )
    this.turnLifecycle = new ChatTurnLifecycleService(
      this.operationService,
      this.runtime,
      this.debugLogService,
    )
  }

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
    this.debugLogService.appendEvent(active.debugLogPath, event)
  }

  private emitPiEvent(
    active: ActiveChatStream,
    event: PiAgentStreamEvent,
    mutations: ChatStreamMutation[],
  ): void {
    if (!shouldSyncAssistantPartsBeforeEmit(event)) {
      this.emit(active, 'chat.pi.event', 'update', {
        event,
        mutations,
      })
      return
    }

    if (!this.syncActiveAssistantParts(active)) {
      throw new Error(`CHAT_STREAM_INVARIANT: Assistant message ${active.messageId} is missing before emitting ${event.type}.`)
    }
    this.emit(active, 'chat.pi.event', 'update', {
      event,
      mutations,
    })
  }

  private ensureSession(sessionId?: string): ChatSession {
    if (!sessionId) {
      return this.sessionService.createSession()
    }

    const existing = this.sessionService.getSession(sessionId)
    if (existing) return existing

    return this.sessionService.createSession()
  }

  respondToolApproval(input: {
    streamId: string
    approvalId: string
    toolCallId: string
    approved: boolean
    remember?: boolean
    reason?: string
  }): boolean {
    return this.approvalCoordinator.respondToolApproval(this.activeStreams, input)
  }

  private maybeUpdateFirstTurnTitle(
    active: ActiveChatStream,
    sessionId: string,
    question: string,
  ): void {
    const currentSession = this.sessionService.getSession(sessionId)
    if (!currentSession || currentSession.titleSource !== 'auto') return
    if (currentSession.title.trim() !== DEFAULT_CHAT_SESSION_TITLE) return
    if (!question) return

    const userMessages = this.messageService
      .listMessages(sessionId)
      .filter((message) => message.role === 'user' && message.status === 'done')
    if (userMessages.length !== 1) return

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
    debugLogPath?: string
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
    const activeSessionStreamId = this.activeSessionStreams.get(session.id)
    if (activeSessionStreamId) {
      throw new Error('CHAT_SESSION_BUSY: 当前会话已有回复正在生成，请等待完成或先取消。')
    }

    const now = Date.now()
    const mode: ChatPipelineMode = input.mode ?? 'default'
    const wikiWriteback = input.wikiWriteback !== false

    const userMessage = this.messageService.createMessage({
      sessionId: session.id,
      role: 'user',
      parts: createUserMessageParts(input, message, mode, wikiWriteback),
      status: 'done',
    })

    const assistantMessage = this.messageService.createMessage({
      sessionId: session.id,
      role: 'assistant',
      parts: [createPipelinePart(mode, wikiWriteback), { type: 'text', partId: 'text-1', text: '' }],
      status: 'streaming',
    })

    this.sessionService.touchSession(session.id, now)

    const streamId = randomUUID()
    const runId = `chat:${streamId}`
    const turnId = randomUUID()
    const operationId = this.operationService.createOperation({
      context: {
        mode,
        model: requestedModel,
        runId,
        thinkingEnabled: input.thinkingEnabled === true,
        userMessageId: userMessage.id,
        wikiWriteback,
      },
      messageId: assistantMessage.id,
      sessionId: session.id,
      streamId,
      title: 'chat stream',
      turnId,
      type: 'stream',
    })
    const active: ActiveChatStream = {
      streamId,
      sessionId: session.id,
      messageId: assistantMessage.id,
      userMessageId: userMessage.id,
      runId,
      turnId,
      operationId,
      mode,
      model: requestedModel,
      controller: new AbortController(),
      seq: 0,
      cancelled: false,
      clientViewId: input.clientViewId,
      activeToolNames: new Set(),
      assistantParts: assistantMessage.parts,
      approvedToolApprovalKeys: new Set(),
      blockedToolCallReasons: new Map(),
      agentTranscript: [],
      toolOperationIds: new Map(),
      approvalOperationIds: new Map(),
    }
    active.debugLogPath = this.debugLogService.createStreamLog({
      streamId,
      sessionId: session.id,
      messageId: assistantMessage.id,
      userMessageId: userMessage.id,
      model: requestedModel,
      mode,
      wikiWriteback,
      thinkingEnabled: input.thinkingEnabled === true,
      clientViewId: input.clientViewId,
      selectedSkillSlugs: input.selectedSkills?.map((skill) => skill.slug) ?? [],
    })
    this.debugLogService.append(active.debugLogPath, {
      type: 'stream.input.persisted',
      timestamp: now,
      streamId,
      sessionId: session.id,
      messageId: assistantMessage.id,
      data: {
        runId,
        userMessageId: userMessage.id,
        assistantMessageId: assistantMessage.id,
        messageLength: message.length,
        inputDocumentNodeCount: input.inputDocument?.nodes.length ?? 0,
        userParts: summarizePartsForLog(userMessage.parts),
        assistantParts: summarizePartsForLog(assistantMessage.parts),
      },
    })

    this.activeStreams.set(streamId, active)
    this.activeSessionStreams.set(session.id, streamId)
    this.logger.info({
      streamId,
      sessionId: session.id,
      model: requestedModel,
      mode: input.mode ?? 'default',
      wikiWriteback: input.wikiWriteback !== false,
      skillCount: input.selectedSkills?.length ?? 0,
      thinkingEnabled: input.thinkingEnabled === true,
      messageLength: message.length,
      clientViewId: input.clientViewId,
      debugLogPath: active.debugLogPath,
    }, 'stream started')

    this.emit(active, 'chat.stream.started', 'start', {
      session,
      userMessage,
      assistantMessage,
    })

    const systemPromptAppend = buildSkillContextPrompt(input.selectedSkills)
    const initialActivatedSkills = selectedSkillsToActivated(input.selectedSkills)
    let modelMessage = message
    try {
      modelMessage = expandSkillCommand(message)
    } catch (error) {
      this.logger.warn({
        error: error instanceof Error ? error.message : String(error),
        message: message.slice(0, 120),
      }, 'skill command expansion failed')
    }

    void this.runModelStream(active, session.id, modelMessage, requestedModel, mode, wikiWriteback, {
      initialActivatedSkills,
      systemPromptAppend,
      thinkingEnabled: input.thinkingEnabled === true,
    })

    return {
      streamId,
      session,
      userMessage,
      assistantMessage,
      debugLogPath: active.debugLogPath,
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

    this.debugLogService.append(active.debugLogPath, {
      type: 'stream.cancel.requested',
      timestamp: Date.now(),
      streamId: active.streamId,
      sessionId: active.sessionId,
      messageId: active.messageId,
      data: {
        runId: active.runId,
        seq: active.seq,
        paused: active.paused === true,
        hasPendingApproval: Boolean(active.pendingApproval),
      },
    })
    active.cancelled = true
    this.syncActiveAssistantParts(active)
    const cancelledMessage = this.messageService.markCancelled(active.messageId)
    if (cancelledMessage) {
      this.sessionService.touchSession(active.sessionId)
      this.emit(active, 'chat.stream.cancelled', 'complete', {
        message: cancelledMessage,
      })
    }

    this.activeStreams.delete(streamId)
    this.approvalCoordinator.cancelPending(active, '用户已取消本次请求。')
    this.turnLifecycle.cancelTurn(active, {
      message: '用户已取消本次请求。',
      reason: 'cancelled',
      context: {
        cancelReason: 'user_cancelled',
      },
    })
    active.controller.abort('user_cancelled')
    this.debugLogService.append(active.debugLogPath, {
      type: 'stream.cancel.completed',
      timestamp: Date.now(),
      streamId: active.streamId,
      sessionId: active.sessionId,
      messageId: active.messageId,
      data: {
        runId: active.runId,
      },
    })
    return true
  }

  private releaseSessionTurn(active: ActiveChatStream): void {
    if (this.activeSessionStreams.get(active.sessionId) === active.streamId) {
      this.activeSessionStreams.delete(active.sessionId)
    }
  }

  private syncActiveAssistantParts(active: ActiveChatStream): ChatMessage | null {
    return this.messageService.updateMessageParts(active.messageId, active.assistantParts, 'streaming')
  }

  private emitStreamCompleted(
    active: ActiveChatStream,
    message: ChatMessage,
    finishReason: 'stop' | 'error',
    data: Record<string, unknown> = {},
  ): void {
    this.emit(active, 'chat.stream.completed', 'complete', {
      message,
      finishReason,
    })
    this.debugLogService.append(active.debugLogPath, {
      type: 'stream.completed',
      timestamp: Date.now(),
      streamId: active.streamId,
      sessionId: active.sessionId,
      messageId: active.messageId,
      data: {
        runId: active.runId,
        finishReason,
        ...data,
        finalStatus: message.status,
        parts: summarizePartsForLog(message.parts),
      },
    })
  }

  private emitStreamError(
    active: ActiveChatStream,
    message: ChatMessage | null | undefined,
    code: string,
    errorMessage: string,
    options: {
      data?: Record<string, unknown>
      emitEvent?: boolean
    } = {},
  ): void {
    if (message && options.emitEvent !== false) {
      this.emit(active, 'chat.stream.error', 'complete', {
        message,
        error: {
          code,
          message: errorMessage,
        },
      })
    }
    this.debugLogService.append(active.debugLogPath, {
      type: 'stream.failed',
      timestamp: Date.now(),
      streamId: active.streamId,
      sessionId: active.sessionId,
      messageId: active.messageId,
      data: {
        runId: active.runId,
        code,
        message: errorMessage,
        ...options.data,
        finalStatus: message?.status,
        parts: summarizePartsForLog(message?.parts ?? []),
      },
    })
  }

  private buildPipelineContextMessages(
    sessionId: string,
    active: ActiveChatStream,
    question: string,
  ): ChatModelMessage[] {
    const messages = this.messageService
      .listMessages(sessionId)
      .filter((message) => message.id !== active.messageId && message.status === 'done')
      .map(chatMessageToModelMessage)
      .filter((message): message is ChatModelMessage => Boolean(message))

    const last = messages[messages.length - 1]
    if (!last || last.role !== 'user' || last.content.trim() !== question.trim()) {
      messages.push({ role: 'user', content: question })
    }

    return messages
  }

  private ensureToolOperation(
    active: ActiveChatStream,
    input: {
      args?: unknown
      toolCallId: string
      toolName: string
    },
  ): string {
    const existing = active.toolOperationIds.get(input.toolCallId)
    if (existing) return existing

    const manifest = this.toolRegistry.get(input.toolName)
    const argsPreview = stringifyPreview(input.args, 2000)
    const toolOperationId = this.operationService.createOperation({
      context: {
        argsPreview,
        humanIntervention: manifest?.humanIntervention ?? 'unknown',
        riskLevel: manifest?.riskLevel,
        runId: active.runId,
        toolCallId: input.toolCallId,
        toolName: input.toolName,
        turnId: active.turnId,
      },
      messageId: active.messageId,
      parentId: active.operationId,
      sessionId: active.sessionId,
      streamId: active.streamId,
      title: input.toolName,
      turnId: active.turnId,
      type: 'tool_call',
    })
    active.toolOperationIds.set(input.toolCallId, toolOperationId)
    this.debugLogService.append(active.debugLogPath, {
      type: 'tool.before_call',
      timestamp: Date.now(),
      streamId: active.streamId,
      sessionId: active.sessionId,
      messageId: active.messageId,
      data: {
        runId: active.runId,
        toolCallId: input.toolCallId,
        toolName: input.toolName,
        humanIntervention: manifest?.humanIntervention ?? 'unknown',
        riskLevel: manifest?.riskLevel,
        approvalPolicy: DEFAULT_DOIY_APPROVAL_RUNTIME_POLICY,
        argsPreview,
      },
    })

    return toolOperationId
  }

  private async requestPipelineToolApproval(
    active: ActiveChatStream,
    request: PiToolApprovalRequest,
  ): Promise<{ approved: boolean; reason?: string }> {
    if (active.cancelled || active.controller.signal.aborted) {
      return {
        approved: false,
        reason: 'Stream was cancelled before tool execution.',
      }
    }

    this.ensureToolOperation(active, {
      args: request.args,
      toolCallId: request.toolCallId,
      toolName: request.toolName,
    })
    const decision = await this.approvalCoordinator.requestToolApproval(active, request)
    return {
      approved: decision.approved,
      reason: decision.reason,
    }
  }

  private resolvePipelineToolNames(mode: ChatPipelineMode, allowedWriteTools: string[]): Set<string> {
    if (mode === 'wiki') {
      return new Set(['wiki_list', 'wiki_read'])
    }

    const allowedWriteToolSet = new Set(allowedWriteTools)
    return new Set(
      this.toolRegistry
        .list()
        .filter((manifest) =>
          manifest.enabledByDefault
          && (manifest.humanIntervention === 'never' || allowedWriteToolSet.has(manifest.name)),
        )
        .map((manifest) => manifest.name),
    )
  }

  private applyPipelineEvent(
    active: ActiveChatStream,
    event: AgentQueryStreamEvent,
  ): AgentCitation[] | null {
    if (event.kind === 'agent.query.meta') {
      return event.payload.citations
    }
    if (event.kind === 'agent.query.pi.event') {
      this.applyPipelinePiEvent(active, event.payload.event)
    }
    return null
  }

  private applyPipelinePiEvent(active: ActiveChatStream, event: PiAgentStreamEvent): string | null {
    if (event.type === 'message_end' && shouldBufferAgentMessage(active, event.message)) {
      active.agentTranscript.push(event.message as AgentMessage)
      this.debugLogService.append(active.debugLogPath, {
        type: 'agent.session.message.buffered',
        timestamp: Date.now(),
        streamId: active.streamId,
        sessionId: active.sessionId,
        messageId: active.messageId,
        data: {
          bufferedMessageCount: active.agentTranscript.length,
          role: (event.message as { role?: unknown }).role,
          runId: active.runId,
          turnId: active.turnId,
        },
      })
    }
    if (active.cancelled) return null

    this.debugLogService.append(active.debugLogPath, {
      type: 'agent.pi_event.raw',
      timestamp: Date.now(),
      streamId: active.streamId,
      sessionId: active.sessionId,
      messageId: active.messageId,
      data: summarizePiStreamEventForLog(event),
    })

    if (event.type === 'tool_execution_start' || event.type === 'tool_execution_update') {
      this.ensureToolOperation(active, {
        args: event.args,
        toolCallId: event.toolCallId,
        toolName: event.toolName,
      })
    }

    const mutations = this.presenter.handlePiEvent(active, event)

    if (event.type === 'tool_execution_end') {
      const toolOperationId = active.toolOperationIds.get(event.toolCallId)
      this.operationService.finishOperation(
        toolOperationId,
        event.isError ? 'failed' : 'succeeded',
        {
          context: {
            isError: event.isError,
            runId: active.runId,
            resultPreview: stringifyPreview(event.result, 2000),
            toolCallId: event.toolCallId,
            toolName: event.toolName,
            turnId: active.turnId,
          },
          errorMessage: event.isError ? stringifyPreview(event.result, 500) : undefined,
        },
      )
      active.toolOperationIds.delete(event.toolCallId)
    }

    this.emitPiEvent(active, event, mutations)

    if (event.type === 'message_start' || event.type === 'message_end' || event.type === 'turn_end') {
      return readPiAssistantError(event.message)
    }
    if (event.type === 'agent_end') {
      for (const message of event.messages) {
        const error = readPiAssistantError(message)
        if (error) return error
      }
    }
    return null
  }

  private async runModelStream(
    active: ActiveChatStream,
    sessionId: string,
    question: string,
    requestedModel: string,
    mode: ChatPipelineMode,
    wikiWriteback: boolean,
    options?: {
      initialActivatedSkills?: DoiyActivatedSkillContext[]
      systemPromptAppend?: string
      thinkingEnabled?: boolean
    },
  ): Promise<void> {
    try {
      const modelId = requestedModel
      this.logger.info({
        streamId: active.streamId,
        sessionId,
        model: modelId,
        mode,
        wikiWriteback,
        skillPromptLength: options?.systemPromptAppend?.length ?? 0,
        thinkingEnabled: options?.thinkingEnabled === true,
      }, 'model request')
      this.debugLogService.append(active.debugLogPath, {
        type: 'model.request',
        timestamp: Date.now(),
        streamId: active.streamId,
        sessionId,
        messageId: active.messageId,
        data: {
          model: modelId,
          mode,
          wikiWriteback,
          thinkingEnabled: options?.thinkingEnabled === true,
          skillPromptLength: options?.systemPromptAppend?.length ?? 0,
          initialActivatedSkills: options?.initialActivatedSkills,
        },
      })
      const allowedWriteTools = this.runtime.allowedWriteToolsForRequest(question)
      const runId = active.runId
      const contextMessages = this.buildPipelineContextMessages(sessionId, active, question)
      active.activeToolNames = this.resolvePipelineToolNames(mode, allowedWriteTools)
      this.operationService.updateOperation(active.operationId, {
        context: {
          activeToolNames: [...active.activeToolNames],
          allowedWriteTools,
          contextMessageCount: contextMessages.length,
          mode,
          model: modelId,
          runId,
          turnId: active.turnId,
        },
      })
      this.debugLogService.append(active.debugLogPath, {
        type: 'pipeline.request.built',
        timestamp: Date.now(),
        streamId: active.streamId,
        sessionId,
        messageId: active.messageId,
        data: {
          runId,
          mode,
          questionLength: question.length,
          contextMessageCount: contextMessages.length,
          activeToolNames: [...active.activeToolNames],
          allowedWriteTools,
        },
      })
      if (active.cancelled || active.controller.signal.aborted) {
        return
      }
      const pipeline = resolvePipeline(mode)
      let terminalModelError: string | null = null
      let pipelineCitations: AgentCitation[] = []
      this.debugLogService.append(active.debugLogPath, {
        type: 'pipeline.execute.started',
        timestamp: Date.now(),
        streamId: active.streamId,
        sessionId,
        messageId: active.messageId,
        data: {
          runId,
          mode,
        },
      })
      const result = await pipeline.execute({
        abortSignal: active.controller.signal,
        allowedWriteTools,
        contextMessages,
        initialActivatedSkills: options?.initialActivatedSkills,
        modelId,
        onApprovalRequired: (request) => this.requestPipelineToolApproval(active, request),
        onEvent: (event) => {
          const citations = this.applyPipelineEvent(active, event)
          if (citations) pipelineCitations = citations
        },
        onPiEvent: (event) => {
          terminalModelError = this.applyPipelinePiEvent(active, event) ?? terminalModelError
        },
        question,
        queryMode: 'global',
        runId,
        systemPromptAppend: options?.systemPromptAppend,
        thinkingEnabled: options?.thinkingEnabled === true,
        wikiWriteback,
      })
      if (pipelineCitations.length === 0) {
        pipelineCitations = result.citations
      }

      if (active.cancelled) {
        return
      }

      if (active.streamAbortError) {
        throw new Error(active.streamAbortError.message)
      }

      if (terminalModelError) {
        throw new Error(`MODEL_API_ERROR: ${terminalModelError}`)
      }

      this.emit(active, 'chat.stream.meta', 'update', {
        model: modelId,
      })

      const returnedAnswer = result.answer.trim()
      const existingAnswerText = summarizeFinalAssistantParts(active.assistantParts).normalizedAnswer
      if (returnedAnswer && !existingAnswerText) {
        const delta = createAssistantTextDeltaMutation(active.assistantParts, {
          partType: 'text',
          delta: returnedAnswer,
        })
        const { parts: nextParts } = reduceChatMessageParts(active.assistantParts, {
          type: 'assistant-text-delta',
          delta,
        })
        active.assistantParts = nextParts
        const updatedMessage = this.messageService.updateMessageParts(active.messageId, nextParts, 'streaming')
        this.debugLogService.append(active.debugLogPath, {
          type: 'message.pipeline_answer.appended',
          timestamp: Date.now(),
          streamId: active.streamId,
          sessionId,
          messageId: active.messageId,
          data: {
            runId: active.runId,
            answerLength: returnedAnswer.length,
            partCountAfter: updatedMessage?.parts.length ?? nextParts.length,
          },
        })
      }

      const { hasTextContent, normalizedAnswer, toolCount } = summarizeFinalAssistantParts(active.assistantParts)
      this.debugLogService.append(active.debugLogPath, {
        type: 'message.snapshot.before_finalize',
        timestamp: Date.now(),
        streamId: active.streamId,
        sessionId,
        messageId: active.messageId,
        data: {
          runId: active.runId,
          hasTextContent,
          answerLength: normalizedAnswer.length,
          toolCount,
          parts: summarizePartsForLog(active.assistantParts),
        },
      })

      if (pipelineCitations.length > 0) {
        const citationParts = pipelineCitations.slice(0, 8).map(toCitationPart)
        const { parts: nextParts } = reduceChatMessageParts(active.assistantParts, {
          type: 'citations-replace',
          citations: citationParts,
        })
        active.assistantParts = nextParts
        this.messageService.updateMessageParts(active.messageId, nextParts, 'streaming')
        this.debugLogService.append(active.debugLogPath, {
          type: 'message.citations.appended',
          timestamp: Date.now(),
          streamId: active.streamId,
          sessionId,
          messageId: active.messageId,
          data: {
            runId: active.runId,
            citationCount: citationParts.length,
            totalCitationCount: pipelineCitations.length,
            documents: citationParts.map((part) => part.documentName || part.documentId),
          },
        })
      }

      const messageBeforeDone = this.syncActiveAssistantParts(active) ?? this.messageService.getMessage(active.messageId)
      const incompleteTools = (messageBeforeDone?.parts ?? []).filter(isIncompleteToolPart)
      if (messageBeforeDone && incompleteTools.length > 0) {
        const toolNames = incompleteTools.map((tool) => tool.toolName).join(', ')
        const errorText = `模型在工具调用完成前停止，未完成的工具：${toolNames}。请重试，或换用工具调用更稳定的模型。`
        const failedParts = failIncompleteToolParts(messageBeforeDone.parts, errorText, buildToolCallDisplay)
        active.assistantParts = failedParts
        this.messageService.updateMessageParts(active.messageId, failedParts, 'streaming')
        const errorMessage = this.messageService.markError(active.messageId, 'INCOMPLETE_TOOL_CALL', errorText)
        this.debugLogService.append(active.debugLogPath, {
          type: 'stream.incomplete_tools_guard',
          timestamp: Date.now(),
          streamId: active.streamId,
          sessionId,
          messageId: active.messageId,
          data: {
            incompleteTools: incompleteTools.map((tool) => ({
              toolCallId: tool.toolCallId,
              toolName: tool.toolName,
              status: tool.status,
            })),
            errorText,
          },
        })
        this.turnLifecycle.failTurn(active, {
          code: 'INCOMPLETE_TOOL_CALL',
          context: {
            incompleteTools: incompleteTools.length,
          },
          discardReason: 'incomplete_tool_call',
          message: errorText,
        })
        if (errorMessage) {
          this.sessionService.touchSession(sessionId)
          this.emitStreamError(active, errorMessage, 'INCOMPLETE_TOOL_CALL', errorText)
        }
        return
      }

      this.turnLifecycle.commitTranscript(active)
      const finalMessage = this.messageService.markDone(active.messageId)
      if (!finalMessage) {
        throw new Error('Assistant message not found after stream.')
      }

      this.turnLifecycle.finishStream(active, 'succeeded', {
        context: {
          finishReason: 'stop',
        },
      })
      this.maybeUpdateFirstTurnTitle(active, sessionId, question)
      this.sessionService.touchSession(sessionId)
      this.emitStreamCompleted(active, finalMessage, 'stop')
    } catch (error) {
      if (active.controller.signal.aborted) {
        this.logger.info({
          streamId: active.streamId,
          sessionId,
          reason: String(active.controller.signal.reason ?? 'aborted'),
        }, 'stream aborted')
        if (active.streamAbortError) {
          this.syncActiveAssistantParts(active)
          const errorMessage = this.messageService.markError(
            active.messageId,
            active.streamAbortError.code,
            active.streamAbortError.message,
          )
          this.turnLifecycle.failTurn(active, {
            code: active.streamAbortError.code,
            context: {
              reason: String(active.controller.signal.reason ?? 'aborted'),
            },
            discardReason: active.streamAbortError.code,
            message: active.streamAbortError.message,
          })
          this.emitStreamError(
            active,
            errorMessage,
            active.streamAbortError.code,
            active.streamAbortError.message,
            {
              emitEvent: this.activeStreams.has(active.streamId),
              data: {
                reason: String(active.controller.signal.reason ?? 'aborted'),
              },
            },
          )
          return
        }
        if (!active.cancelled) {
          active.cancelled = true
        }
        this.syncActiveAssistantParts(active)
        const cancelledMessage = this.messageService.markCancelled(active.messageId)
        this.turnLifecycle.cancelTurn(active, {
          context: {
            abortReason: String(active.controller.signal.reason ?? 'aborted'),
          },
          message: 'Stream aborted.',
          reason: 'aborted',
        })
        if (cancelledMessage && this.activeStreams.has(active.streamId)) {
          this.emit(active, 'chat.stream.cancelled', 'complete', {
            message: cancelledMessage,
          })
        }
        this.debugLogService.append(active.debugLogPath, {
          type: 'stream.aborted',
          timestamp: Date.now(),
          streamId: active.streamId,
          sessionId,
          messageId: active.messageId,
          data: {
            runId: active.runId,
            reason: String(active.controller.signal.reason ?? 'aborted'),
          },
        })
      } else {
        const disposition = classifyChatStreamError({
          error,
          parts: active.assistantParts,
        })
        this.debugLogService.append(active.debugLogPath, {
          type: 'stream.error.classified',
          timestamp: Date.now(),
          streamId: active.streamId,
          sessionId,
          messageId: active.messageId,
          data: {
            runId: active.runId,
            disposition,
            rawError: error instanceof Error ? {
              name: error.name,
              message: error.message,
              stack: error.stack,
            } : String(error),
            parts: summarizePartsForLog(active.assistantParts),
          },
        })
        if (disposition.kind === 'complete') {
          this.logger.warn({
            streamId: active.streamId,
            sessionId,
            errorCode: disposition.code,
            errorMessage: disposition.message,
          }, 'stream recovered from non-fatal error')
          if (!hasVisibleAssistantText(active.assistantParts) && disposition.message.trim()) {
            const delta = createAssistantTextDeltaMutation(active.assistantParts, {
              partType: 'text',
              delta: disposition.message.trim(),
            })
            const { parts: recoveredParts } = reduceChatMessageParts(active.assistantParts, {
              type: 'assistant-text-delta',
              delta,
            })
            active.assistantParts = recoveredParts
            const recoveredMessage = this.messageService.updateMessageParts(active.messageId, recoveredParts, 'streaming')
            this.debugLogService.append(active.debugLogPath, {
              type: 'message.recoverable_error_text.appended',
              timestamp: Date.now(),
              streamId: active.streamId,
              sessionId,
              messageId: active.messageId,
              data: {
                runId: active.runId,
                errorCode: disposition.code,
                messageLength: disposition.message.trim().length,
                partCountAfter: recoveredMessage?.parts.length ?? recoveredParts.length,
              },
            })
          }
          try {
            this.turnLifecycle.commitTranscript(active)
          } catch (commitError) {
            const commitMessage = commitError instanceof Error ? commitError.message : String(commitError)
            this.syncActiveAssistantParts(active)
            const failedMessage = this.messageService.markError(
              active.messageId,
              'TRANSCRIPT_COMMIT_FAILED',
              commitMessage,
            )
            this.turnLifecycle.failTurn(active, {
              code: 'TRANSCRIPT_COMMIT_FAILED',
              discardReason: 'transcript_commit_failed',
              message: commitMessage,
            })
            if (failedMessage) {
              this.emitStreamError(active, failedMessage, 'TRANSCRIPT_COMMIT_FAILED', commitMessage)
            }
            return
          }
          this.syncActiveAssistantParts(active)
          const completedMessage = this.messageService.markDone(active.messageId)
          if (completedMessage) {
            this.turnLifecycle.finishStream(active, 'succeeded', {
              context: {
                finishReason: 'error',
                recovered: true,
              },
            })
            this.emitStreamCompleted(active, completedMessage, 'error', {
              recovered: true,
            })
          }
          return
        }
        this.logger.error({
          streamId: active.streamId,
          sessionId,
          errorCode: disposition.code,
          errorMessage: disposition.message,
        }, 'stream failed')
        this.syncActiveAssistantParts(active)
        const errorMessage = this.messageService.markError(active.messageId, disposition.code, disposition.message)
        this.turnLifecycle.failTurn(active, {
          code: disposition.code,
          discardReason: disposition.code,
          message: disposition.message,
        })

        if (errorMessage) {
          this.emitStreamError(active, errorMessage, disposition.code, disposition.message)
        }
      }
    } finally {
      this.debugLogService.append(active.debugLogPath, {
        type: 'stream.cleanup',
        timestamp: Date.now(),
        streamId: active.streamId,
        sessionId,
        messageId: active.messageId,
        data: {
          runId: active.runId,
          paused: active.paused === true,
          activeBeforeCleanup: this.activeStreams.has(active.streamId),
        },
      })
      if (!active.paused) {
        this.activeStreams.delete(active.streamId)
        this.releaseSessionTurn(active)
      }
    }
  }
}
