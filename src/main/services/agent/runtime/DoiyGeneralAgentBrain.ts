import type { DoiyToolRegistry } from '../tools/registry'
import type {
  DoiyAgentBrain,
  DoiyAgentContext,
  DoiyAgentInstruction,
  DoiyAgentState,
  DoiyApprovalRequest,
  DoiyToolCall,
} from './types'

export interface DoiyGeneralAgentBrainOptions {
  toolRegistry: DoiyToolRegistry
  activeToolNames: string[]
}

type LlmResultPayload = {
  content?: string
  parentMessageId?: string
  toolCalls?: DoiyToolCall[]
}

type ApprovalResultPayload = {
  approved: boolean
  toolCall?: DoiyToolCall
  reason?: string
}

function asLlmResultPayload(payload: unknown): LlmResultPayload {
  if (!payload || typeof payload !== 'object') return {}
  const value = payload as Record<string, unknown>
  return {
    content: typeof value.content === 'string' ? value.content : undefined,
    parentMessageId: typeof value.parentMessageId === 'string' ? value.parentMessageId : undefined,
    toolCalls: Array.isArray(value.toolCalls)
      ? value.toolCalls.filter((item): item is DoiyToolCall => {
          if (!item || typeof item !== 'object') return false
          const toolCall = item as Partial<DoiyToolCall>
          return typeof toolCall.id === 'string' && typeof toolCall.name === 'string'
        })
      : undefined,
  }
}

function asApprovalResultPayload(payload: unknown): ApprovalResultPayload {
  if (!payload || typeof payload !== 'object') return { approved: false }
  const value = payload as Record<string, unknown>
  const toolCall = value.toolCall
  return {
    approved: value.approved === true,
    reason: typeof value.reason === 'string' ? value.reason : undefined,
    toolCall:
      toolCall && typeof toolCall === 'object'
        ? (toolCall as DoiyToolCall)
        : undefined,
  }
}

function createApprovalRequest(toolCall: DoiyToolCall, registry: DoiyToolRegistry): DoiyApprovalRequest {
  const manifest = registry.get(toolCall.name)
  return {
    id: `approval-${toolCall.id}`,
    reason: manifest?.humanIntervention === 'always'
      ? `Tool "${toolCall.name}" is marked as always requiring approval.`
      : `Tool "${toolCall.name}" requires user review before execution.`,
    riskLevel: manifest?.riskLevel ?? 'review',
    toolCall,
  }
}

function nextQueuedApproval(state: DoiyAgentState): DoiyAgentInstruction | null {
  const [nextRequest, ...remainingRequests] = state.pendingApprovalQueue ?? []
  if (!nextRequest) return null
  return {
    payload: {
      ...nextRequest,
      remainingRequests,
    },
    type: 'request_user_approval',
  }
}

export class DoiyGeneralAgentBrain implements DoiyAgentBrain {
  private readonly activeToolNames: Set<string>

  constructor(private readonly options: DoiyGeneralAgentBrainOptions) {
    this.activeToolNames = new Set(options.activeToolNames)
  }

  async decide(
    context: DoiyAgentContext,
    state: DoiyAgentState,
  ): Promise<DoiyAgentInstruction | DoiyAgentInstruction[]> {
    if (state.status === 'interrupted') {
      return { reason: 'interrupted', type: 'finish' }
    }

    switch (context.phase) {
      case 'init':
      case 'tool_result':
      case 'tools_batch_result':
        {
          const nextApproval = nextQueuedApproval(state)
          if (nextApproval) return nextApproval
          return { payload: context.payload, type: 'call_llm' }
        }
      case 'job_result':
      case 'sub_agent_result':
      case 'compression_result':
      case 'plan_result': {
        return { payload: context.payload, type: 'call_llm' }
      }

      case 'llm_result': {
        const payload = asLlmResultPayload(context.payload)
        const toolCalls = payload.toolCalls ?? []

        if (toolCalls.length === 0) {
          return {
            payload: { content: payload.content },
            reason: 'llm_completed_without_tool_calls',
            type: 'finish',
          }
        }

        const safeToolCalls: DoiyToolCall[] = []
        const approvalRequests: DoiyApprovalRequest[] = []

        for (const toolCall of toolCalls) {
          const manifest = this.options.toolRegistry.get(toolCall.name)
          if (!manifest || !this.activeToolNames.has(toolCall.name)) {
            throw new Error(`DOIY_TOOL_NOT_AVAILABLE: Tool is not active in this runtime: ${toolCall.name}`)
          }

          if (manifest.humanIntervention !== 'never') {
            approvalRequests.push(createApprovalRequest(toolCall, this.options.toolRegistry))
          } else {
            safeToolCalls.push(toolCall)
          }
        }

        const instructions: DoiyAgentInstruction[] = []
        if (safeToolCalls.length === 1) {
          instructions.push({ payload: { toolCall: safeToolCalls[0] }, type: 'call_tool' })
        } else if (safeToolCalls.length > 1) {
          instructions.push({ payload: { toolCalls: safeToolCalls }, type: 'call_tools_batch' })
        }

        if (approvalRequests.length > 0) {
          const [firstRequest, ...remainingRequests] = approvalRequests
          instructions.push({
            payload: {
              ...firstRequest,
              remainingRequests,
            },
            type: 'request_user_approval',
          })
        }

        return instructions
      }

      case 'approval_result': {
        const payload = asApprovalResultPayload(context.payload)
        if (!payload.approved || !payload.toolCall) {
          const nextApproval = nextQueuedApproval(state)
          if (nextApproval) return nextApproval
          return {
            payload: {
              reason: payload.reason ?? 'approval_rejected',
            },
            type: 'call_llm',
          }
        }
        return { payload: { toolCall: payload.toolCall }, type: 'call_tool' }
      }

      case 'clarification_result': {
        return { payload: context.payload, type: 'call_llm' }
      }

      case 'error': {
        return { payload: context.payload, reason: 'error', type: 'finish' }
      }
    }
  }
}
