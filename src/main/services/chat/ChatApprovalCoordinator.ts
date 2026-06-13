import type { ChatToolApproval, PiToolApprovalRequest } from '@/shared/ipc'
import { stringifyPreview } from '@/shared/textPreview'
import { evaluateToolApproval, getToolApprovalSessionCacheKey } from '../agent/toolApprovalPolicy'
import type { DoiyToolManifest } from '../agent/tools'
import type { ChatDebugLogService } from './ChatDebugLogService'
import type { ChatOperationService } from './ChatOperationService'
import type { ChatStreamPresenter } from './ChatStreamPresenter'
import { toChatToolApproval } from './chatPiRuntimeAdapters'
import type { ActiveChatStream, EmitPiAgentEvent } from './ChatStreamTypes'

type ToolApprovalDecisionInput = {
  streamId: string
  approvalId: string
  toolCallId: string
  approved: boolean
  remember?: boolean
  reason?: string
}

type ToolApprovalReviewInput = {
  active: ActiveChatStream
  args: unknown
  manifest: DoiyToolManifest
  toolCallId: string
  toolName: string
}

export class ChatApprovalCoordinator {
  constructor(
    private readonly presenter: ChatStreamPresenter,
    private readonly debugLogService: ChatDebugLogService,
    private readonly operationService: ChatOperationService,
    private readonly emitPiEvent: EmitPiAgentEvent,
  ) {}

  async reviewToolCall(input: ToolApprovalReviewInput): Promise<{ block: true; reason: string } | undefined> {
    const { active, args, manifest, toolCallId, toolName } = input
    const approvalDecision = evaluateToolApproval(manifest, args, active.approvedToolApprovalKeys)
    if (approvalDecision.action === 'allow') {
      if (manifest.humanIntervention !== 'never') {
        this.debugLogService.append(active.debugLogPath, {
          type: 'tool.approval.auto_allowed',
          timestamp: Date.now(),
          streamId: active.streamId,
          sessionId: active.sessionId,
          messageId: active.messageId,
          data: {
            runId: active.runId,
            toolCallId,
            toolName,
            reason: approvalDecision.reason,
          },
        })
      }
      return undefined
    }

    const decision = await this.requestToolApproval(active, {
      approvalId: `approval-${toolCallId}`,
      args,
      kind: 'tool-call',
      reason: approvalDecision.reason,
      riskLevel: manifest.riskLevel,
      toolCallId,
      toolName,
    })
    if (decision.approved) {
      const cacheKey = decision.remember ? getToolApprovalSessionCacheKey(manifest, args) : undefined
      if (cacheKey) active.approvedToolApprovalKeys.add(cacheKey)
      return undefined
    }

    const reason = decision.reason?.trim() || 'User rejected this tool call.'
    this.debugLogService.append(active.debugLogPath, {
      type: 'tool.before_call.blocked',
      timestamp: Date.now(),
      streamId: active.streamId,
      sessionId: active.sessionId,
      messageId: active.messageId,
      data: {
        runId: active.runId,
        toolCallId,
        toolName,
        reason,
      },
    })
    const toolOperationId = active.toolOperationIds.get(toolCallId)
    this.operationService.finishOperation(toolOperationId, 'rejected', {
      context: {
        reason,
        runId: active.runId,
        toolCallId,
      },
      errorMessage: reason,
    })
    active.toolOperationIds.delete(toolCallId)
    return {
      block: true,
      reason,
    }
  }

  requestToolApproval(
    active: ActiveChatStream,
    request: PiToolApprovalRequest,
  ): Promise<{ approved: boolean; remember?: boolean; reason?: string }> {
    if (active.pendingApproval) {
      throw new Error('AGENT_APPROVAL_CONFLICT: Another tool approval is already pending.')
    }

    return new Promise((resolve) => {
      const approval = toChatToolApproval(request)
      const inputPreview = stringifyPreview(request.args)
      const approvalOperationId = this.operationService.createOperation({
        context: {
          approvalId: request.approvalId,
          reason: request.reason,
          riskLevel: request.riskLevel,
          toolCallId: request.toolCallId,
          toolName: request.toolName,
        },
        messageId: active.messageId,
        parentId: active.toolOperationIds.get(request.toolCallId),
        sessionId: active.sessionId,
        status: 'paused',
        streamId: active.streamId,
        title: `${request.toolName} approval`,
        turnId: active.turnId,
        type: 'approval',
      })
      active.approvalOperationIds.set(request.approvalId, approvalOperationId)
      const mutation = this.presenter.applyToolPart(active, {
        type: 'tool',
        approval,
        input: inputPreview,
        status: 'running',
        toolCallId: request.toolCallId,
        toolName: request.toolName,
      })
      this.emitPiEvent(active, {
        type: 'tool_approval_required',
        approval,
        inputPreview,
      }, [mutation])
      this.debugLogService.append(active.debugLogPath, {
        type: 'tool.approval.requested',
        timestamp: Date.now(),
        streamId: active.streamId,
        sessionId: active.sessionId,
        messageId: active.messageId,
        data: {
          runId: active.runId,
          approvalId: request.approvalId,
          toolCallId: request.toolCallId,
          toolName: request.toolName,
          riskLevel: request.riskLevel,
          reason: request.reason,
        },
      })
      active.paused = true
      active.pendingApproval = {
        approval,
        resolve,
      }
    })
  }

  respondToolApproval(
    activeStreams: Map<string, ActiveChatStream>,
    input: ToolApprovalDecisionInput,
  ): boolean {
    const active = activeStreams.get(input.streamId)
    if (!active?.pendingApproval) return false
    const pending = active.pendingApproval
    if (
      pending.approval.approvalId !== input.approvalId
      || pending.approval.toolCallId !== input.toolCallId
    ) {
      return false
    }

    const approval: ChatToolApproval = {
      ...pending.approval,
      status: input.approved ? 'approved' : 'rejected',
    }
    const approvalOperationId = active.approvalOperationIds.get(input.approvalId)
    this.operationService.finishOperation(
      approvalOperationId,
      input.approved ? 'succeeded' : 'rejected',
      {
        context: {
          approvalId: input.approvalId,
          approved: input.approved,
          hasReason: Boolean(input.reason?.trim()),
          remember: input.approved && input.remember === true,
          toolCallId: input.toolCallId,
        },
        errorMessage: input.approved ? undefined : (input.reason?.trim() || 'Tool approval rejected.'),
      },
    )
    active.approvalOperationIds.delete(input.approvalId)
    const output = input.approved ? undefined : (input.reason?.trim() || '已拒绝执行工具。')
    const mutation = this.presenter.applyToolPart(active, {
      type: 'tool',
      approval,
      output,
      status: input.approved ? 'running' : 'done',
      toolCallId: pending.approval.toolCallId,
      toolName: pending.approval.toolName,
    })
    this.emitPiEvent(active, {
      type: 'tool_approval_decided',
      approval,
      output,
    }, [mutation])
    active.pendingApproval = undefined
    active.paused = false
    this.debugLogService.append(active.debugLogPath, {
      type: 'tool.approval.decided',
      timestamp: Date.now(),
      streamId: active.streamId,
      sessionId: active.sessionId,
      messageId: active.messageId,
      data: {
        runId: active.runId,
        approvalId: input.approvalId,
        toolCallId: input.toolCallId,
        approved: input.approved,
        remember: input.approved && input.remember === true,
        hasReason: Boolean(input.reason?.trim()),
      },
    })
    pending.resolve({
      approved: input.approved,
      remember: input.approved && input.remember === true,
      reason: input.reason,
    })
    return true
  }

  cancelPending(active: ActiveChatStream, reason: string): void {
    const pending = active.pendingApproval
    if (!pending) return
    const approvalOperationId = active.approvalOperationIds.get(pending.approval.approvalId)
    this.operationService.finishOperation(approvalOperationId, 'cancelled', {
      context: {
        approvalId: pending.approval.approvalId,
        reason,
        toolCallId: pending.approval.toolCallId,
      },
      errorMessage: reason,
    })
    active.approvalOperationIds.delete(pending.approval.approvalId)
    active.pendingApproval = undefined
    active.paused = false
    pending.resolve({
      approved: false,
      reason,
    })
  }
}
