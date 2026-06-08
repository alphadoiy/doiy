import type { ChatAgentRuntime } from './ChatAgentRuntime'
import type { ChatDebugLogService } from './ChatDebugLogService'
import type { ChatOperationService, ChatOperationStatus } from './ChatOperationService'
import type { ActiveChatStream } from './ChatStreamTypes'

type ToolTerminalStatus = Extract<ChatOperationStatus, 'cancelled' | 'failed' | 'interrupted'>
type StreamTerminalStatus = Extract<ChatOperationStatus, 'cancelled' | 'failed' | 'succeeded'>

type StreamFinishInput = {
  code?: string
  context?: Record<string, unknown>
  message?: string
}

type FailTurnInput = {
  code: string
  context?: Record<string, unknown>
  discardReason: string
  message: string
  toolStatus?: ToolTerminalStatus
}

type CancelTurnInput = {
  context?: Record<string, unknown>
  message: string
  reason: string
}

function buildTurnContext(
  active: ActiveChatStream,
  context: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    ...context,
    runId: active.runId,
    transcriptMessageCount: active.agentTranscript.length,
    turnId: active.turnId,
  }
}

export class ChatTurnLifecycleService {
  constructor(
    private readonly operationService: ChatOperationService,
    private readonly runtime: ChatAgentRuntime,
    private readonly debugLogService: ChatDebugLogService,
  ) {}

  commitTranscript(active: ActiveChatStream): void {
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

  finishStream(
    active: ActiveChatStream,
    status: StreamTerminalStatus,
    input: StreamFinishInput = {},
  ): void {
    if (active.streamOperationFinalized) return

    this.operationService.finishOperation(active.operationId, status, {
      context: buildTurnContext(active, input.context),
      errorCode: input.code,
      errorMessage: input.message,
    })
    active.streamOperationFinalized = true
  }

  failTurn(active: ActiveChatStream, input: FailTurnInput): void {
    this.finishRemainingToolOperations(active, input.toolStatus ?? 'failed', input.message)
    this.finishStream(active, 'failed', {
      code: input.code,
      context: {
        ...input.context,
        code: input.code,
      },
      message: input.message,
    })
    this.discardRuntimeSession(active, input.discardReason)
  }

  cancelTurn(active: ActiveChatStream, input: CancelTurnInput): void {
    this.finishRemainingToolOperations(active, 'cancelled', input.message)
    this.finishStream(active, 'cancelled', {
      context: {
        ...input.context,
        reason: input.reason,
      },
      message: input.message,
    })
    this.discardRuntimeSession(active, input.reason)
  }

  private discardRuntimeSession(active: ActiveChatStream, reason: string): void {
    if (active.runtimeSessionDiscarded) return

    this.runtime.discardRuntimeSession(active, reason)
    active.runtimeSessionDiscarded = true
  }

  private finishRemainingToolOperations(
    active: ActiveChatStream,
    status: ToolTerminalStatus,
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
}
