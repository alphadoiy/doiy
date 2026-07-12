import type {
  ArtifactRef,
  ChatMessage,
  ChatMessageToolPart,
  ChatStreamMutation,
  PiAgentMessageSnapshot,
  PiAgentStreamEvent,
} from '@/shared/ipc'
import { readPiTextStreamDelta } from '@/shared/chatMessageParts'
import { createAssistantTextDeltaMutation, reduceChatMessageParts } from '@/shared/chatStreamReducer'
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

export class ChatStreamPresenter {
  constructor(
    private readonly messageService: ChatMessageService,
    private readonly debugLogService: ChatDebugLogService,
  ) {}

  handlePiEvent(active: ActiveChatStream, event: PiAgentStreamEvent): ChatStreamMutation[] {
    if (event.type === 'message_update') {
      const textDelta = readPiTextStreamDelta(event)
      if (textDelta) {
        const mutation = createAssistantTextDeltaMutation(active.assistantParts, textDelta)
        this.reduceActiveParts(active, {
          type: 'assistant-text-delta',
          delta: mutation,
        })
        return [{
          type: 'assistant-text-delta',
          partId: mutation.partId,
          partType: mutation.partType,
          delta: mutation.delta,
        }]
      }
      return []
    }

    if (event.type === 'message_end' && event.message.role === 'assistant') {
      active.lastAssistantStopReason = readPiAssistantStopReason(event.message)
      const mutation = this.syncAssistantMessageContent(active, event.message)
      return mutation ? [mutation] : []
    }

    if (event.type === 'tool_execution_start') {
      const blockReason = toolCallStartBlockReason(event.toolName, active.activeToolNames)
      const mutation = this.applyToolPart(active, {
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
      return [mutation]
    }

    if (event.type === 'tool_execution_update') {
      const mutation = this.applyToolPart(active, {
        type: 'tool',
        input: formatPiValue(event.args),
        output: readPiToolOutput(event.partialResult),
        status: 'running',
        toolCallId: event.toolCallId,
        toolName: event.toolName,
      })
      return [mutation]
    }

    if (event.type === 'tool_execution_end') {
      const blockReason = active.blockedToolCallReasons.get(event.toolCallId)
      if (blockReason) {
        active.blockedToolCallReasons.delete(event.toolCallId)
      }
      const mutations: ChatStreamMutation[] = []
      mutations.push(this.applyToolPart(active, {
        type: 'tool',
        output: blockReason ?? readPiToolOutput(event.result),
        status: event.isError ? 'error' : 'done',
        toolCallId: event.toolCallId,
        toolName: event.toolName,
      }))
      if (!event.isError) {
        const artifactMutation = this.appendArtifacts(active, extractArtifactsFromToolResult(event.result))
        if (artifactMutation) mutations.push(artifactMutation)
      }
      return mutations
    }
    return []
  }

  applyToolPart(
    active: ActiveChatStream,
    toolPart: ChatMessageToolPart,
  ): ChatStreamMutation {
    this.requireMessage(active)
    const existing = active.assistantParts.find(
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

    const partCountBefore = active.assistantParts.length
    const reduction = this.reduceActiveParts(active, {
      type: 'tool-upsert',
      toolPart: mergedToolPart,
    })
    const nextParts = reduction.parts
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
        partCountBefore,
        partCountAfter: nextParts.length,
      },
    })
    return {
      type: 'tool-upsert',
      toolPart: mergedToolPart,
    }
  }

  private appendArtifacts(active: ActiveChatStream, artifacts: ArtifactRef[] | undefined): ChatStreamMutation | null {
    if (!artifacts?.length) return null
    this.requireMessage(active)
    const partCountBefore = active.assistantParts.length
    const reduction = this.reduceActiveParts(active, {
      type: 'artifacts-append',
      artifacts,
    })
    if (!reduction.changed) return null
    const nextParts = reduction.parts
    this.messageService.updateMessageParts(active.messageId, nextParts, 'streaming')
    this.debugLogService.append(active.debugLogPath, {
      type: 'message.artifacts.appended',
      timestamp: Date.now(),
      streamId: active.streamId,
      sessionId: active.sessionId,
      messageId: active.messageId,
      data: {
        artifacts,
        partCountBefore,
        partCountAfter: nextParts.length,
        parts: nextParts,
      },
    })
    return {
      type: 'artifacts-append',
      artifacts,
    }
  }

  private syncAssistantMessageContent(active: ActiveChatStream, snapshot: PiAgentMessageSnapshot): ChatStreamMutation | null {
    const contentParts = piAssistantMessageContentParts(snapshot)
    if (contentParts.length === 0) return null
    this.requireMessage(active)
    const partCountBefore = active.assistantParts.length
    const reduction = this.reduceActiveParts(active, {
      type: 'assistant-content-snapshot',
      contentParts,
    })
    if (!reduction.changed) return null
    const nextParts = reduction.parts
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
        partCountBefore,
        partCountAfter: updated.parts.length,
      },
    })
    return {
      type: 'assistant-content-snapshot',
      contentParts,
    }
  }

  private reduceActiveParts(
    active: ActiveChatStream,
    mutation: Parameters<typeof reduceChatMessageParts>[1],
  ): ReturnType<typeof reduceChatMessageParts> {
    const reduction = reduceChatMessageParts(active.assistantParts, mutation)
    if (reduction.changed) {
      active.assistantParts = reduction.parts
    }
    return reduction
  }

  private requireMessage(active: ActiveChatStream): ChatMessage {
    const message = this.messageService.getMessage(active.messageId)
    if (!message) {
      throw new Error(`CHAT_STREAM_INVARIANT: Assistant message ${active.messageId} is missing for stream ${active.streamId}.`)
    }
    return message
  }
}
