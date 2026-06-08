import type { App } from 'electron'
import { randomUUID } from 'node:crypto'
import type { AgentMessage } from '@earendil-works/pi-agent-core'
import type {
  ChatMessage,
  ChatMessagePart,
  ChatMessageToolPart,
  ChatPipelineMode,
  ChatSession,
  ChatStreamEvent,
  ChatStreamEventKind,
  ChatStreamEventPayloadMap,
  PiAgentStreamEvent,
  StartChatStreamInput,
} from '@/shared/ipc'
import { stringifyPreview } from '@/shared/textPreview'
import { startAgentJob } from '../agent/AgentJobStarter'
import { isAgentEvent } from '../agent/agentHarnessEvents'
import { DEFAULT_DOIY_APPROVAL_RUNTIME_POLICY } from '../agent/toolApprovalPolicy'
import { createDefaultToolRegistry } from '../agent/tools'
import { loadChatModelSettings } from '../preferences/PreferenceService'
import { ChatMessageService } from './ChatMessageService'
import { ChatSessionService, DEFAULT_CHAT_SESSION_TITLE } from './ChatSessionService'
import { getLogger } from '../logging/LoggerService'
import type { DoiyActivatedSkillContext } from '../agent/types'
import { buildSkillContextPrompt, expandSkillCommand } from '../skills'
import { appendWikiLog } from '../wiki'
import { classifyChatStreamError } from './streamErrorPolicy'
import { ChatDebugLogService } from './ChatDebugLogService'
import {
  createPipelinePart,
  createUserMessageParts,
  deriveSessionTitleFromQuestion,
  hasTextPart,
  selectedSkillsToActivated,
  summarizePartsForLog,
} from './chatMessageRuntimeAdapters'
import {
  readPiAssistantError,
  shellFailureAfterToolCall,
  toCitationPart,
  toPiAgentStreamEvent,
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

export class ChatStreamService {
  private readonly sessionService = new ChatSessionService()
  private readonly messageService = new ChatMessageService()
  private readonly debugLogService = new ChatDebugLogService()
  private readonly activeStreams = new Map<string, ActiveChatStream>()
  private readonly activeSessionStreams = new Map<string, string>()
  private readonly logger = getLogger('chat.stream')
  private readonly operationService = new ChatOperationService()
  private readonly runtime: ChatAgentRuntime
  private readonly presenter: ChatStreamPresenter
  private readonly approvalCoordinator: ChatApprovalCoordinator

  constructor(
    private readonly app: App,
    private readonly emitEvent: EmitChatStreamEvent,
  ) {
    this.runtime = new ChatAgentRuntime(app, this.debugLogService)
    this.presenter = new ChatStreamPresenter(
      this.messageService,
      this.debugLogService,
      (active, event) => this.emitPiEvent(active, event),
    )
    this.approvalCoordinator = new ChatApprovalCoordinator(
      this.presenter,
      this.debugLogService,
      this.operationService,
      (active, event) => this.emitPiEvent(active, event),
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

  private emitPiEvent(active: ActiveChatStream, event: PiAgentStreamEvent): void {
    this.emit(active, 'chat.pi.event', 'update', { event })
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

  private scheduleWikiWriteback(input: {
    answer: string
    question: string
    runId: string
    active?: ActiveChatStream
  }): void {
    this.debugLogService.append(input.active?.debugLogPath, {
      type: 'wiki.writeback.scheduling',
      timestamp: Date.now(),
      streamId: input.active?.streamId ?? input.runId,
      sessionId: input.active?.sessionId ?? '',
      messageId: input.active?.messageId,
      data: {
        runId: input.runId,
        answerLength: input.answer.length,
        questionLength: input.question.length,
      },
    })
    appendWikiLog({
      kind: 'query',
      title: input.question.slice(0, 80),
      runId: input.runId,
      trigger: 'chat',
      status: 'succeeded',
    })

    try {
      startAgentJob({
        taskType: 'wiki_persist_insight',
        payload: {
          question: input.question,
          answer: input.answer,
          trigger: 'post-query',
          sourceRunId: input.runId,
        },
      })
    } catch (error) {
      this.debugLogService.append(input.active?.debugLogPath, {
        type: 'wiki.writeback.schedule_failed',
        timestamp: Date.now(),
        streamId: input.active?.streamId ?? input.runId,
        sessionId: input.active?.sessionId ?? '',
        messageId: input.active?.messageId,
        data: {
          runId: input.runId,
          error: error instanceof Error ? error.message : String(error),
        },
      })
      this.logger.warn({
        runId: input.runId,
        error: error instanceof Error ? error.message : String(error),
      }, 'wiki writeback scheduling failed')
    }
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
      parts: [createPipelinePart(mode, wikiWriteback), { type: 'text', text: '' }],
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
    const cancelledMessage = this.messageService.markCancelled(active.messageId)
    if (cancelledMessage) {
      this.sessionService.touchSession(active.sessionId)
      this.emit(active, 'chat.stream.cancelled', 'complete', {
        message: cancelledMessage,
      })
    }

    this.activeStreams.delete(streamId)
    this.approvalCoordinator.cancelPending(active, '用户已取消本次请求。')
    for (const [toolCallId, operationId] of active.toolOperationIds) {
      this.operationService.finishOperation(operationId, 'cancelled', {
        context: {
          reason: 'user_cancelled',
          toolCallId,
        },
        errorMessage: '用户已取消本次请求。',
      })
    }
    active.toolOperationIds.clear()
    this.operationService.finishOperation(active.operationId, 'cancelled', {
      context: {
        runId: active.runId,
        turnId: active.turnId,
        transcriptMessageCount: active.agentTranscript.length,
      },
      errorMessage: '用户已取消本次请求。',
    })
    this.runtime.discardRuntimeSession(active, 'cancelled')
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

  private commitAgentTranscript(active: ActiveChatStream): void {
    if (active.agentTranscript.length === 0) {
      this.debugLogService.append(active.debugLogPath, {
        type: 'agent.session.turn.commit_skipped',
        timestamp: Date.now(),
        streamId: active.streamId,
        sessionId: active.sessionId,
        messageId: active.messageId,
        data: {
          runId: active.runId,
          turnId: active.turnId,
          reason: 'empty_transcript',
        },
      })
      return
    }

    try {
      this.runtime.commitAgentTurn(active, active.agentTranscript)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      throw Object.assign(new Error(message), { code: 'TRANSCRIPT_COMMIT_FAILED' })
    }
  }

  private finishRemainingToolOperations(
    active: ActiveChatStream,
    status: 'cancelled' | 'failed' | 'interrupted',
    errorMessage: string,
  ): void {
    for (const [toolCallId, operationId] of active.toolOperationIds) {
      this.operationService.finishOperation(operationId, status, {
        context: {
          runId: active.runId,
          toolCallId,
          turnId: active.turnId,
        },
        errorMessage,
      })
    }
    active.toolOperationIds.clear()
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
      const promptInput = await this.runtime.buildPromptInput({
        contextDocumentIds: undefined,
        mode,
        question,
      })
      if (active.cancelled || active.controller.signal.aborted) {
        return
      }
      const allowedWriteTools = this.runtime.allowedWriteToolsForRequest(question)
      const runId = active.runId
      this.operationService.updateOperation(active.operationId, {
        context: {
          allowedWriteTools,
          citationCount: promptInput.citations.length,
          mode,
          model: modelId,
          promptLength: promptInput.prompt.length,
          runId,
          turnId: active.turnId,
        },
      })
      this.debugLogService.append(active.debugLogPath, {
        type: 'prompt.built',
        timestamp: Date.now(),
        streamId: active.streamId,
        sessionId,
        messageId: active.messageId,
        data: {
          runId,
          mode,
          questionLength: question.length,
          promptLength: promptInput.prompt.length,
          citationCount: promptInput.citations.length,
          citationDocuments: [...new Set(promptInput.citations.map((citation) => citation.documentName || citation.documentId))].slice(0, 20),
          allowedWriteTools,
        },
      })
      const harnessSession = await this.runtime.resolveSession({
        allowedWriteTools,
        modelId,
        mode,
        sessionId,
        systemPromptAppend: options?.systemPromptAppend,
        thinkingEnabled: options?.thinkingEnabled === true,
      })
      if (active.cancelled || active.controller.signal.aborted) {
        this.runtime.releaseSession(sessionId)
        return
      }
      active.activeToolNames = new Set(harnessSession.toolNames)
      this.debugLogService.append(active.debugLogPath, {
        type: 'agent.session.resolved',
        timestamp: Date.now(),
        streamId: active.streamId,
        sessionId,
        messageId: active.messageId,
        data: {
          runId,
          harness: true,
          reused: harnessSession.reused,
          mode,
          model: modelId,
          allowedWriteTools,
          activeToolNames: harnessSession.toolNames,
          configKey: harnessSession.configKey,
          historyMessageCount: harnessSession.historyMessageCount,
        },
      })
      const { harness } = harnessSession
      const registry = createDefaultToolRegistry()
      let terminalModelError: string | null = null
      const unsubscribeToolCall = harness.on('tool_call', async (event) => {
        if (active.cancelled || active.controller.signal.aborted) {
          return {
            block: true,
            reason: 'Stream was cancelled before tool execution.',
          }
        }
        const manifest = registry.get(event.toolName)
        const argsPreview = stringifyPreview(event.input, 2000)
        const toolOperationId = this.operationService.createOperation({
          context: {
            argsPreview,
            humanIntervention: manifest?.humanIntervention ?? 'unknown',
            riskLevel: manifest?.riskLevel,
            runId,
            toolCallId: event.toolCallId,
            toolName: event.toolName,
            turnId: active.turnId,
          },
          messageId: active.messageId,
          parentId: active.operationId,
          sessionId,
          streamId: active.streamId,
          title: event.toolName,
          turnId: active.turnId,
          type: 'tool_call',
        })
        active.toolOperationIds.set(event.toolCallId, toolOperationId)
        this.debugLogService.append(active.debugLogPath, {
          type: 'tool.before_call',
          timestamp: Date.now(),
          streamId: active.streamId,
          sessionId,
          messageId: active.messageId,
          data: {
            runId,
            toolCallId: event.toolCallId,
            toolName: event.toolName,
            humanIntervention: manifest?.humanIntervention ?? 'unknown',
            riskLevel: manifest?.riskLevel,
            approvalPolicy: DEFAULT_DOIY_APPROVAL_RUNTIME_POLICY,
            argsPreview,
          },
        })
        if (active.lastAssistantStopReason === 'length') {
          const reason = '模型在工具参数生成过程中触发 length 停止，已阻断本轮工具执行，避免执行半截参数。请重试，或换用工具调用更稳定的模型。'
          active.streamAbortError = {
            code: 'INCOMPLETE_TOOL_CALL',
            message: reason,
          }
          this.debugLogService.append(active.debugLogPath, {
            type: 'tool.before_call.blocked_length_stop',
            timestamp: Date.now(),
            streamId: active.streamId,
            sessionId,
            messageId: active.messageId,
            data: {
              runId,
              toolCallId: event.toolCallId,
              toolName: event.toolName,
              stopReason: active.lastAssistantStopReason,
              argsPreview,
              reason,
            },
          })
          this.operationService.finishOperation(toolOperationId, 'failed', {
            context: {
              reason,
              runId,
              toolCallId: event.toolCallId,
              turnId: active.turnId,
            },
            errorCode: 'INCOMPLETE_TOOL_CALL',
            errorMessage: reason,
          })
          active.toolOperationIds.delete(event.toolCallId)
          active.controller.abort('length_stop_tool_call')
          return {
            block: true,
            reason,
          }
        }
        if (!manifest) return undefined
        return this.approvalCoordinator.reviewToolCall({
          active,
          args: event.input,
          manifest,
          toolCallId: event.toolCallId,
          toolName: event.toolName,
        })
      })
      const unsubscribeToolResult = harness.on('tool_result', async (event) => {
        return shellFailureAfterToolCall(event.toolName, { content: event.content, details: event.details })
      })
      const unsubscribe = harness.subscribe((agentEvent) => {
        if (!isAgentEvent(agentEvent)) return
        if (agentEvent.type === 'message_end' && shouldBufferAgentMessage(active, agentEvent.message)) {
          active.agentTranscript.push(agentEvent.message as AgentMessage)
          this.debugLogService.append(active.debugLogPath, {
            type: 'agent.session.message.buffered',
            timestamp: Date.now(),
            streamId: active.streamId,
            sessionId,
            messageId: active.messageId,
            data: {
              bufferedMessageCount: active.agentTranscript.length,
              role: (agentEvent.message as { role?: unknown }).role,
              runId,
              turnId: active.turnId,
            },
          })
        }
        if (active.cancelled) return
        const event = toPiAgentStreamEvent(agentEvent)
        this.debugLogService.append(active.debugLogPath, {
          type: 'agent.pi_event.raw',
          timestamp: Date.now(),
          streamId: active.streamId,
          sessionId,
          messageId: active.messageId,
          data: event,
        })
        this.presenter.handlePiEvent(active, event)
        if (event.type === 'message_start' || event.type === 'message_end' || event.type === 'turn_end') {
          terminalModelError = readPiAssistantError(event.message) ?? terminalModelError
        } else if (event.type === 'agent_end') {
          for (const message of event.messages) {
            terminalModelError = readPiAssistantError(message) ?? terminalModelError
          }
        }
        if (event.type === 'tool_execution_end') {
          const toolOperationId = active.toolOperationIds.get(event.toolCallId)
          this.operationService.finishOperation(
            toolOperationId,
            event.isError ? 'failed' : 'succeeded',
            {
              context: {
                isError: event.isError,
                runId,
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
        this.emitPiEvent(active, event)
      })
      const abortHandler = () => {
        void harness.abort()
      }
      active.controller.signal.addEventListener('abort', abortHandler, { once: true })
      try {
        this.debugLogService.append(active.debugLogPath, {
          type: 'agent.prompt.started',
          timestamp: Date.now(),
          streamId: active.streamId,
          sessionId,
          messageId: active.messageId,
          data: {
            runId,
            promptLength: promptInput.prompt.length,
          },
        })
        await harness.prompt(promptInput.prompt)
        await harness.waitForIdle()
        this.debugLogService.append(active.debugLogPath, {
          type: 'agent.prompt.idle',
          timestamp: Date.now(),
          streamId: active.streamId,
          sessionId,
          messageId: active.messageId,
          data: {
            runId,
          },
        })
      } finally {
        active.controller.signal.removeEventListener('abort', abortHandler)
        unsubscribe()
        unsubscribeToolCall()
        unsubscribeToolResult()
        this.runtime.releaseSession(sessionId)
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

      const current = this.messageService.getMessage(active.messageId)
      const hasTextContent = Boolean(
        current?.parts.some((part) => (part.type === 'text' || part.type === 'thinking') && part.text.trim()),
      )
      const normalizedAnswer = (current?.parts ?? [])
        .filter((part): part is Extract<ChatMessagePart, { type: 'text' }> => part.type === 'text')
        .map((part) => part.text)
        .join('')
        .trim()
      const toolParts = (current?.parts ?? []).filter((part): part is ChatMessageToolPart => part.type === 'tool')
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
          toolCount: toolParts.length,
          parts: summarizePartsForLog(current?.parts ?? []),
        },
      })
      const toolOnlySummary = (() => {
        if (normalizedAnswer || toolParts.length === 0) return ''
        const lastTool = toolParts[toolParts.length - 1]
        if (lastTool.status === 'error') {
          return `工具 ${lastTool.toolName} 调用失败：${lastTool.output ?? '请展开工具卡片查看详情。'}`
        }
        return `已完成工具 ${lastTool.toolName} 调用。`
      })()

      if (!hasTextContent && (normalizedAnswer || toolOnlySummary)) {
        const visibleText = normalizedAnswer || toolOnlySummary
        const preservedParts = (current?.parts ?? []).filter((part) =>
          part.type !== 'text' || part.text.trim(),
        )
        this.messageService.updateMessageParts(active.messageId, [...preservedParts, { type: 'text', text: visibleText }], 'streaming')
        this.presenter.emitSyntheticTextUpdate(active, visibleText)
      }

      if (promptInput.citations.length > 0) {
        const latestMessage = this.messageService.getMessage(active.messageId)
        if (latestMessage) {
          const nonCitationParts = latestMessage.parts.filter((part) => part.type !== 'citation')
          const citationParts = promptInput.citations.slice(0, 8).map(toCitationPart)
          this.messageService.updateMessageParts(active.messageId, [...nonCitationParts, ...citationParts], 'streaming')
          this.debugLogService.append(active.debugLogPath, {
            type: 'message.citations.appended',
            timestamp: Date.now(),
            streamId: active.streamId,
            sessionId,
            messageId: active.messageId,
            data: {
              runId: active.runId,
              citationCount: citationParts.length,
              totalCitationCount: promptInput.citations.length,
              documents: citationParts.map((part) => part.documentName || part.documentId),
            },
          })
        }
      }

      if (mode === 'wiki' && wikiWriteback && normalizedAnswer) {
        this.scheduleWikiWriteback({
          answer: normalizedAnswer,
          active,
          question,
          runId,
        })
      }

      const messageBeforeDone = this.messageService.getMessage(active.messageId)
      const incompleteTools = (messageBeforeDone?.parts ?? []).filter(isIncompleteToolPart)
      if (messageBeforeDone && incompleteTools.length > 0) {
        const toolNames = incompleteTools.map((tool) => tool.toolName).join(', ')
        const errorText = `模型在工具调用完成前停止，未完成的工具：${toolNames}。请重试，或换用工具调用更稳定的模型。`
        const failedParts = failIncompleteToolParts(messageBeforeDone.parts, errorText, buildToolCallDisplay)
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
        this.finishRemainingToolOperations(active, 'failed', errorText)
        this.operationService.finishOperation(active.operationId, 'failed', {
          context: {
            code: 'INCOMPLETE_TOOL_CALL',
            runId: active.runId,
            transcriptMessageCount: active.agentTranscript.length,
            turnId: active.turnId,
          },
          errorCode: 'INCOMPLETE_TOOL_CALL',
          errorMessage: errorText,
        })
        this.runtime.discardRuntimeSession(active, 'incomplete_tool_call')
        if (errorMessage) {
          this.sessionService.touchSession(sessionId)
          this.emit(active, 'chat.stream.error', 'complete', {
            message: errorMessage,
            error: {
              code: 'INCOMPLETE_TOOL_CALL',
              message: errorText,
            },
          })
          this.debugLogService.append(active.debugLogPath, {
            type: 'stream.failed',
            timestamp: Date.now(),
            streamId: active.streamId,
            sessionId,
            messageId: active.messageId,
            data: {
              runId: active.runId,
              code: 'INCOMPLETE_TOOL_CALL',
              message: errorText,
              finalStatus: errorMessage.status,
              parts: summarizePartsForLog(errorMessage.parts),
            },
          })
        }
        return
      }

      this.commitAgentTranscript(active)
      const finalMessage = this.messageService.markDone(active.messageId)
      if (!finalMessage) {
        throw new Error('Assistant message not found after stream.')
      }

      this.operationService.finishOperation(active.operationId, 'succeeded', {
        context: {
          finishReason: 'stop',
          runId: active.runId,
          transcriptMessageCount: active.agentTranscript.length,
          turnId: active.turnId,
        },
      })
      this.maybeUpdateFirstTurnTitle(active, sessionId, question)
      this.sessionService.touchSession(sessionId)
      this.emit(active, 'chat.stream.completed', 'complete', {
        message: finalMessage,
        finishReason: 'stop',
      })
      this.debugLogService.append(active.debugLogPath, {
        type: 'stream.completed',
        timestamp: Date.now(),
        streamId: active.streamId,
        sessionId,
        messageId: active.messageId,
        data: {
          runId: active.runId,
          finishReason: 'stop',
          finalStatus: finalMessage.status,
          parts: summarizePartsForLog(finalMessage.parts),
        },
      })
    } catch (error) {
      if (active.controller.signal.aborted) {
        this.logger.info({
          streamId: active.streamId,
          sessionId,
          reason: String(active.controller.signal.reason ?? 'aborted'),
        }, 'stream aborted')
        if (active.streamAbortError) {
          const errorMessage = this.messageService.markError(
            active.messageId,
            active.streamAbortError.code,
            active.streamAbortError.message,
          )
          this.finishRemainingToolOperations(active, 'failed', active.streamAbortError.message)
          this.operationService.finishOperation(active.operationId, 'failed', {
            context: {
              code: active.streamAbortError.code,
              reason: String(active.controller.signal.reason ?? 'aborted'),
              runId: active.runId,
              transcriptMessageCount: active.agentTranscript.length,
              turnId: active.turnId,
            },
            errorCode: active.streamAbortError.code,
            errorMessage: active.streamAbortError.message,
          })
          this.runtime.discardRuntimeSession(active, active.streamAbortError.code)
          if (errorMessage && this.activeStreams.has(active.streamId)) {
            this.emit(active, 'chat.stream.error', 'complete', {
              message: errorMessage,
              error: {
                code: active.streamAbortError.code,
                message: active.streamAbortError.message,
              },
            })
          }
          this.debugLogService.append(active.debugLogPath, {
            type: 'stream.failed',
            timestamp: Date.now(),
            streamId: active.streamId,
            sessionId,
            messageId: active.messageId,
            data: {
              runId: active.runId,
              code: active.streamAbortError.code,
              message: active.streamAbortError.message,
              reason: String(active.controller.signal.reason ?? 'aborted'),
              finalStatus: errorMessage?.status,
              parts: summarizePartsForLog(errorMessage?.parts ?? []),
            },
          })
          return
        }
        if (!active.cancelled) {
          active.cancelled = true
        }
        const cancelledMessage = this.messageService.markCancelled(active.messageId)
        this.finishRemainingToolOperations(active, 'cancelled', 'Stream aborted.')
        this.operationService.finishOperation(active.operationId, 'cancelled', {
          context: {
            reason: String(active.controller.signal.reason ?? 'aborted'),
            runId: active.runId,
            transcriptMessageCount: active.agentTranscript.length,
            turnId: active.turnId,
          },
          errorMessage: 'Stream aborted.',
        })
        this.runtime.discardRuntimeSession(active, 'aborted')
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
        const currentMessage = this.messageService.getMessage(active.messageId)
        const disposition = classifyChatStreamError({
          error,
          parts: currentMessage?.parts ?? [],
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
            parts: summarizePartsForLog(currentMessage?.parts ?? []),
          },
        })
        if (disposition.kind === 'complete') {
          this.logger.warn({
            streamId: active.streamId,
            sessionId,
            errorCode: disposition.code,
            errorMessage: disposition.message,
          }, 'stream recovered from non-fatal error')
          if (currentMessage && !hasTextPart(currentMessage.parts) && disposition.message.trim()) {
            this.messageService.appendTextDelta(active.messageId, disposition.message, 'text')
            this.presenter.emitSyntheticTextUpdate(active, disposition.message)
          }
          try {
            this.commitAgentTranscript(active)
          } catch (commitError) {
            const commitMessage = commitError instanceof Error ? commitError.message : String(commitError)
            const failedMessage = this.messageService.markError(
              active.messageId,
              'TRANSCRIPT_COMMIT_FAILED',
              commitMessage,
            )
            this.runtime.discardRuntimeSession(active, 'transcript_commit_failed')
            this.operationService.finishOperation(active.operationId, 'failed', {
              context: {
                code: 'TRANSCRIPT_COMMIT_FAILED',
                runId: active.runId,
                transcriptMessageCount: active.agentTranscript.length,
                turnId: active.turnId,
              },
              errorCode: 'TRANSCRIPT_COMMIT_FAILED',
              errorMessage: commitMessage,
            })
            if (failedMessage) {
              this.emit(active, 'chat.stream.error', 'complete', {
                message: failedMessage,
                error: {
                  code: 'TRANSCRIPT_COMMIT_FAILED',
                  message: commitMessage,
                },
              })
            }
            return
          }
          const completedMessage = this.messageService.markDone(active.messageId)
          if (completedMessage) {
            this.operationService.finishOperation(active.operationId, 'succeeded', {
              context: {
                finishReason: 'error',
                recovered: true,
                runId: active.runId,
                transcriptMessageCount: active.agentTranscript.length,
                turnId: active.turnId,
              },
            })
            this.emit(active, 'chat.stream.completed', 'complete', {
              message: completedMessage,
              finishReason: 'error',
            })
            this.debugLogService.append(active.debugLogPath, {
              type: 'stream.completed',
              timestamp: Date.now(),
              streamId: active.streamId,
              sessionId,
              messageId: active.messageId,
              data: {
                runId: active.runId,
                finishReason: 'error',
                recovered: true,
                finalStatus: completedMessage.status,
                parts: summarizePartsForLog(completedMessage.parts),
              },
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
        const errorMessage = this.messageService.markError(active.messageId, disposition.code, disposition.message)
        this.finishRemainingToolOperations(active, 'failed', disposition.message)
        this.operationService.finishOperation(active.operationId, 'failed', {
          context: {
            code: disposition.code,
            runId: active.runId,
            transcriptMessageCount: active.agentTranscript.length,
            turnId: active.turnId,
          },
          errorCode: disposition.code,
          errorMessage: disposition.message,
        })
        this.runtime.discardRuntimeSession(active, disposition.code)

        if (errorMessage) {
          this.emit(active, 'chat.stream.error', 'complete', {
            message: errorMessage,
            error: {
              code: disposition.code,
              message: disposition.message,
            },
          })
          this.debugLogService.append(active.debugLogPath, {
            type: 'stream.failed',
            timestamp: Date.now(),
            streamId: active.streamId,
            sessionId,
            messageId: active.messageId,
            data: {
              runId: active.runId,
              code: disposition.code,
              message: disposition.message,
              finalStatus: errorMessage.status,
              parts: summarizePartsForLog(errorMessage.parts),
            },
          })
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
