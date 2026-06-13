import type {
  ArtifactRef,
  ChatMessage,
  ChatMessagePart,
  ChatMessageToolPart,
  PiAgentMessageSnapshot,
  PiAgentStreamEvent,
} from '@/shared/ipc'
import {
  appendArtifactParts,
  isAssistantTextPart,
  upsertChatToolPart,
} from '@/shared/chatMessageParts'
import type { ChatDebugLogService } from './ChatDebugLogService'
import type { ChatMessageService } from './ChatMessageService'
import {
  extractArtifactsFromToolResult,
  formatPiValue,
  piAssistantMessageContentParts,
  readPiAssistantStopReason,
  readPiToolOutput,
  toolCallStartBlockReason,
} from './chatPiRuntimeAdapters'
import { buildToolCallDisplay } from './chatToolDisplay'
import type { ActiveChatStream } from './ChatStreamTypes'

function mergeAssistantContentSnapshot(
  existingParts: ChatMessagePart[],
  contentParts: ChatMessagePart[],
): ChatMessagePart[] {
  if (contentParts.length === 0) return existingParts
  if (existingParts.some((part) => isAssistantTextPart(part) && part.text.length > 0)) {
    return existingParts
  }

  const preservedParts = existingParts.filter((part) => !isAssistantTextPart(part))
  const pipelineParts = preservedParts.filter((part) => part.type === 'pipeline')
  const trailingParts = preservedParts.filter((part) => part.type !== 'pipeline')
  return [...pipelineParts, ...contentParts, ...trailingParts]
}

export class ChatStreamPresenter {
  constructor(
    private readonly messageService: ChatMessageService,
    private readonly debugLogService: ChatDebugLogService,
  ) {}

  handlePiEvent(active: ActiveChatStream, event: PiAgentStreamEvent): void {
    if (event.type === 'message_update') {
      return
    }

    if (event.type === 'message_end' && event.message.role === 'assistant') {
      active.lastAssistantStopReason = readPiAssistantStopReason(event.message)
      this.syncAssistantMessageContent(active, event.message)
      return
    }

    if (event.type === 'tool_execution_start') {
      const blockReason = toolCallStartBlockReason(event.toolName, active.activeToolNames)
      this.applyToolPart(active, {
        type: 'tool',
        input: formatPiValue(event.args),
        output: blockReason,
        status: blockReason ? 'error' : 'running',
        toolCallId: event.toolCallId,
        toolName: event.toolName,
      })
      if (blockReason) {
        active.blockedToolCallReasons.set(event.toolCallId, blockReason)
        active.streamAbortError = {
          code: 'INVALID_TOOL_CALL',
          message: blockReason,
        }
        this.debugLogService.append(active.debugLogPath, {
          type: 'tool.start.blocked',
          timestamp: Date.now(),
          streamId: active.streamId,
          sessionId: active.sessionId,
          messageId: active.messageId,
          data: {
            runId: active.runId,
            toolCallId: event.toolCallId,
            toolName: event.toolName,
            reason: blockReason,
            activeToolNames: [...active.activeToolNames],
          },
        })
        active.controller.abort('invalid_tool_call')
      }
      return
    }

    if (event.type === 'tool_execution_update') {
      this.applyToolPart(active, {
        type: 'tool',
        input: formatPiValue(event.args),
        output: readPiToolOutput(event.partialResult),
        status: 'running',
        toolCallId: event.toolCallId,
        toolName: event.toolName,
      })
      return
    }

    if (event.type === 'tool_execution_end') {
      const blockReason = active.blockedToolCallReasons.get(event.toolCallId)
      if (blockReason) {
        active.blockedToolCallReasons.delete(event.toolCallId)
      }
      this.applyToolPart(active, {
        type: 'tool',
        output: blockReason ?? readPiToolOutput(event.result),
        status: event.isError ? 'error' : 'done',
        toolCallId: event.toolCallId,
        toolName: event.toolName,
      })
      if (!event.isError) {
        this.appendArtifacts(active, extractArtifactsFromToolResult(event.result))
      }
    }
  }

  applyToolPart(
    active: ActiveChatStream,
    toolPart: ChatMessageToolPart,
  ): void {
    const message = this.requireMessage(active)
    const existing = message.parts.find(
      (part): part is ChatMessageToolPart =>
        part.type === 'tool' && part.toolCallId === toolPart.toolCallId,
    )
    const mergedToolPart: ChatMessageToolPart = {
      ...existing,
      ...toolPart,
      input: toolPart.input ?? existing?.input,
      output: toolPart.output ?? existing?.output,
      approval: toolPart.approval ?? existing?.approval,
    }
    mergedToolPart.display = buildToolCallDisplay(mergedToolPart)

    const nextParts = upsertChatToolPart(message.parts, mergedToolPart)
    this.messageService.updateMessageParts(active.messageId, nextParts, 'streaming')
    this.debugLogService.append(active.debugLogPath, {
      type: 'message.tool_part.upserted',
      timestamp: Date.now(),
      streamId: active.streamId,
      sessionId: active.sessionId,
      messageId: active.messageId,
      data: {
        runId: active.runId,
        toolCallId: mergedToolPart.toolCallId,
        toolName: mergedToolPart.toolName,
        status: mergedToolPart.status,
        hasInput: Boolean(mergedToolPart.input),
        hasOutput: Boolean(mergedToolPart.output),
        approvalStatus: mergedToolPart.approval?.status,
        partCountBefore: message.parts.length,
        partCountAfter: nextParts.length,
      },
    })
  }

  private appendArtifacts(active: ActiveChatStream, artifacts: ArtifactRef[] | undefined): void {
    if (!artifacts?.length) return
    const message = this.requireMessage(active)
    const nextParts = appendArtifactParts(message.parts, artifacts)
    if (nextParts === message.parts) return
    this.messageService.updateMessageParts(active.messageId, nextParts, 'streaming')
    this.debugLogService.append(active.debugLogPath, {
      type: 'message.artifacts.appended',
      timestamp: Date.now(),
      streamId: active.streamId,
      sessionId: active.sessionId,
      messageId: active.messageId,
      data: {
        artifacts,
        partCountBefore: message.parts.length,
        partCountAfter: nextParts.length,
        parts: nextParts,
      },
    })
  }

  private syncAssistantMessageContent(active: ActiveChatStream, snapshot: PiAgentMessageSnapshot): void {
    const contentParts = piAssistantMessageContentParts(snapshot)
    if (contentParts.length === 0) return
    const message = this.requireMessage(active)
    const nextParts = mergeAssistantContentSnapshot(message.parts, contentParts)
    if (nextParts === message.parts) return
    const updated = this.messageService.updateMessageParts(active.messageId, nextParts, 'streaming')
    if (!updated) {
      throw new Error(`CHAT_STREAM_INVARIANT: Assistant message ${active.messageId} disappeared while syncing content snapshot.`)
    }
    this.debugLogService.append(active.debugLogPath, {
      type: 'message.pi_snapshot.synced',
      timestamp: Date.now(),
      streamId: active.streamId,
      sessionId: active.sessionId,
      messageId: active.messageId,
      data: {
        runId: active.runId,
        contentPartCount: contentParts.length,
        partCountBefore: message.parts.length,
        partCountAfter: updated.parts.length,
      },
    })
  }

  private requireMessage(active: ActiveChatStream): ChatMessage {
    const message = this.messageService.getMessage(active.messageId)
    if (!message) {
      throw new Error(`CHAT_STREAM_INVARIANT: Assistant message ${active.messageId} is missing for stream ${active.streamId}.`)
    }
    return message
  }
}
