import type {
  ArtifactRef,
  ChatMessagePart,
  ChatMessageToolPart,
  PiAgentMessageSnapshot,
  PiAgentStreamEvent,
} from '@/shared/ipc'
import type { ChatDebugLogService } from './ChatDebugLogService'
import type { ChatMessageService } from './ChatMessageService'
import {
  extractArtifactsFromToolResult,
  formatPiValue,
  isRecord,
  piAssistantMessageContentParts,
  readPiAssistantStopReason,
  readPiToolOutput,
  toolCallStartBlockReason,
} from './chatPiRuntimeAdapters'
import { buildToolCallDisplay } from './chatToolDisplay'
import type { ActiveChatStream, EmitPiAgentEvent } from './ChatStreamTypes'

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
      display: nextPart.display ?? existing.display,
    }
    return next
  }
  next.push(nextPart)
  return next
}

function appendArtifactParts(parts: ChatMessagePart[], artifacts: ArtifactRef[]): ChatMessagePart[] {
  if (artifacts.length === 0) return parts
  const existingPaths = new Set(
    parts
      .filter((part): part is Extract<ChatMessagePart, { type: 'artifact' }> => part.type === 'artifact')
      .map((part) => part.artifact.path),
  )
  const next = [...parts]
  for (const artifact of artifacts) {
    if (existingPaths.has(artifact.path)) continue
    existingPaths.add(artifact.path)
    next.push({ type: 'artifact', artifact })
  }
  return next.length === parts.length ? parts : next
}

function isPiTextualPart(part: ChatMessagePart): part is Extract<ChatMessagePart, { type: 'text' | 'thinking' }> {
  return part.type === 'text' || part.type === 'thinking'
}

function mergePiAssistantContentParts(
  existingParts: ChatMessagePart[],
  contentParts: ChatMessagePart[],
): ChatMessagePart[] {
  const preservedParts = existingParts.filter((part) => !isPiTextualPart(part))
  const pipelineParts = preservedParts.filter((part) => part.type === 'pipeline')
  const trailingParts = preservedParts.filter((part) => part.type !== 'pipeline')
  return [...pipelineParts, ...contentParts, ...trailingParts]
}

export class ChatStreamPresenter {
  constructor(
    private readonly messageService: ChatMessageService,
    private readonly debugLogService: ChatDebugLogService,
    private readonly emitPiEvent: EmitPiAgentEvent,
  ) {}

  emitSyntheticTextUpdate(
    active: ActiveChatStream,
    text: string,
    partType: 'text' | 'thinking' = 'text',
  ): void {
    this.emitPiEvent(active, {
      type: 'message_update',
      message: {
        role: 'assistant',
        content: [{ type: partType, text }],
        timestamp: Date.now(),
      },
      assistantMessageEvent: {
        type: partType === 'thinking' ? 'thinking_delta' : 'text_delta',
        delta: text,
      },
    })
  }

  handlePiEvent(active: ActiveChatStream, event: PiAgentStreamEvent): void {
    if (event.type === 'message_update') {
      const streamEvent = isRecord(event.assistantMessageEvent) ? event.assistantMessageEvent : null
      if (!streamEvent) return
      const type = streamEvent.type
      if (
        type === 'text_start'
        || type === 'text_delta'
        || type === 'text_end'
        || type === 'thinking_start'
        || type === 'thinking_delta'
        || type === 'thinking_end'
      ) {
        this.syncAssistantMessageContent(active, event.message)
      }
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
    const message = this.messageService.getMessage(active.messageId)
    if (!message) return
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

    const nextParts = upsertToolPart(message.parts, mergedToolPart)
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
    const message = this.messageService.getMessage(active.messageId)
    if (!message) return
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

  private syncAssistantMessageContent(active: ActiveChatStream, message: PiAgentMessageSnapshot): void {
    const contentParts = piAssistantMessageContentParts(message)
    const currentMessage = this.messageService.getMessage(active.messageId)
    if (!currentMessage) return
    if (contentParts.length === 0 && !currentMessage.parts.some(isPiTextualPart)) return

    const nextParts = mergePiAssistantContentParts(currentMessage.parts, contentParts)
    this.messageService.updateMessageParts(active.messageId, nextParts, 'streaming')
    this.debugLogService.append(active.debugLogPath, {
      type: 'message.pi_snapshot.synced',
      timestamp: Date.now(),
      streamId: active.streamId,
      sessionId: active.sessionId,
      messageId: active.messageId,
      data: {
        runId: active.runId,
        contentPartCount: contentParts.length,
        partCountBefore: currentMessage.parts.length,
        partCountAfter: nextParts.length,
      },
    })
  }
}
