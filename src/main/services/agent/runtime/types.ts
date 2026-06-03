import type {
  AgentRuntimeCurrentInstruction,
  AgentRuntimeInterruptionSnapshot,
  AgentRuntimeStatus,
  AgentRuntimeToolCallSnapshot,
  AgentRuntimeUsageSnapshot,
} from '@/shared/ipc'

export type DoiyAgentStatus =
  | 'idle'
  | 'running'
  | 'waiting_for_approval'
  | 'waiting_for_clarification'
  | 'done'
  | 'error'
  | 'interrupted'

export type DoiyAgentPhase =
  | 'init'
  | 'llm_result'
  | 'tool_result'
  | 'tools_batch_result'
  | 'approval_result'
  | 'clarification_result'
  | 'plan_result'
  | 'sub_agent_result'
  | 'job_result'
  | 'compression_result'
  | 'error'

export type DoiyToolCategory =
  | 'read'
  | 'search'
  | 'write'
  | 'run'
  | 'web'
  | 'wiki'
  | 'note'
  | 'knowledge'
  | 'plan'
  | 'memory'

export type DoiyToolRiskLevel = 'safe' | 'review' | 'dangerous'

export type DoiyHumanInterventionPolicy = 'never' | 'required' | 'always'

export type DoiyToolExecutionScope = 'main' | 'worker' | 'renderer' | 'sandbox'

export interface DoiyToolDisplay {
  defaultExpanded?: boolean
  detailTemplate?: string
  title: string
  variant?: 'read' | 'search' | 'write' | 'run' | 'web' | 'plan' | 'generic'
}

export interface DoiyApprovalRequest {
  id: string
  kind?: 'tool-call'
  reason: string
  riskLevel: DoiyToolRiskLevel
  toolCall?: DoiyToolCall
  details?: unknown
  remainingRequests?: DoiyApprovalRequest[]
}

export interface DoiyClarificationRequest {
  id: string
  question: string
  options?: Array<{ id: string; label: string; description?: string }>
  allowCustom?: boolean
}

export interface DoiyPlanStep {
  id: string
  title: string
  status: 'pending' | 'in_progress' | 'completed' | 'skipped'
  target?: string
  operation?: string
  acceptanceCriteria?: string[]
}

export interface DoiyPlan {
  id: string
  goal: string
  scope?: string
  assumptions?: string[]
  risks?: string[]
  steps: DoiyPlanStep[]
  verification?: string[]
}

export interface DoiyToolCall {
  id: string
  name: string
  arguments: unknown
}

export interface DoiyToolResult {
  toolCallId: string
  toolName: string
  ok: boolean
  result?: unknown
  error?: { code: string; message: string }
}

export interface DoiyActivatedSkillContext {
  slug: string
  name: string
  description?: string
  activatedAt: number
}

export interface DoiyAgentContext {
  operationId: string
  phase: DoiyAgentPhase
  payload?: unknown
  metadata?: Record<string, unknown>
  stepContext?: Record<string, unknown>
}

export interface DoiyAgentState {
  operationId: string
  status: DoiyAgentStatus
  runtimeStatus: AgentRuntimeStatus
  phase: DoiyAgentPhase
  messages: unknown[]
  createdAt: number
  updatedAt: number
  stepCount: number
  maxSteps?: number
  plan?: DoiyPlan
  pendingApproval?: DoiyApprovalRequest
  pendingApprovalQueue?: DoiyApprovalRequest[]
  pendingClarification?: DoiyClarificationRequest
  currentInstruction?: AgentRuntimeCurrentInstruction
  activeToolCalls: Record<string, AgentRuntimeToolCallSnapshot>
  usage: AgentRuntimeUsageSnapshot
  interruption?: AgentRuntimeInterruptionSnapshot
  toolResults: DoiyToolResult[]
  metadata?: Record<string, unknown>
  error?: { code: string; message: string }
}

export type DoiyAgentInstruction =
  | { type: 'call_llm'; payload?: unknown }
  | { type: 'call_tool'; payload: { toolCall: DoiyToolCall } }
  | { type: 'call_tools_batch'; payload: { toolCalls: DoiyToolCall[]; concurrency?: number } }
  | { type: 'request_user_approval'; payload: DoiyApprovalRequest }
  | { type: 'request_clarification'; payload: DoiyClarificationRequest }
  | { type: 'create_plan'; payload: DoiyPlan }
  | { type: 'update_plan_step'; payload: { stepId: string; status: DoiyPlanStep['status'] } }
  | { type: 'spawn_sub_agent'; payload: { title: string; instruction: string; context?: unknown } }
  | { type: 'run_job'; payload: { taskType: string; payload: Record<string, unknown> } }
  | { type: 'compress_context'; payload?: unknown }
  | { type: 'finish'; reason?: string; payload?: unknown }

export interface DoiyAgentEvent {
  type:
    | 'step_started'
    | 'step_completed'
    | 'instruction_started'
    | 'instruction_completed'
    | 'llm_delta'
    | 'llm_thinking_delta'
    | 'llm_completed'
    | 'tool_call_detected'
    | 'tool_call_delta'
    | 'tool_call_started'
    | 'tool_call_completed'
    | 'approval_requested'
    | 'clarification_requested'
    | 'plan_created'
    | 'plan_step_updated'
    | 'finished'
    | 'error'
  operationId: string
  stepCount: number
  timestamp: number
  payload?: unknown
}

export interface DoiyInstructionExecutorResult {
  state: DoiyAgentState
  events?: DoiyAgentEvent[]
  nextContext?: DoiyAgentContext
}

export type DoiyInstructionExecutor = (
  instruction: DoiyAgentInstruction,
  state: DoiyAgentState,
  context: DoiyAgentContext,
) => Promise<DoiyInstructionExecutorResult>

export interface DoiyAgentBrain {
  decide: (
    context: DoiyAgentContext,
    state: DoiyAgentState,
  ) => Promise<DoiyAgentInstruction | DoiyAgentInstruction[]>
}
