import type { AgentStreamEventKind, AgentStreamEventPayloadMap } from '@/shared/ipc'
import type { AgentCitation } from '../../agent/types'
import type { DoiyActivatedSkillContext, DoiyAgentEvent, DoiyAgentState, DoiyApprovalRequest } from '../../agent/runtime'

export type ChatModelMessage = {
  role: 'system' | 'user' | 'assistant'
  content: string
}

export type AgentQueryStreamEvent = {
  [K in AgentStreamEventKind]: {
    kind: K
    payload: AgentStreamEventPayloadMap[K]
  }
}[AgentStreamEventKind]

export interface PipelineContext {
  question: string
  contextMessages: ChatModelMessage[]
  modelId: string
  runId: string
  thinkingEnabled?: boolean
  wikiWriteback: boolean
  systemPromptAppend?: string
  abortSignal?: AbortSignal
  onEvent: (event: AgentQueryStreamEvent) => void
  onRuntimeEvent?: (event: DoiyAgentEvent) => void
  onApprovalRequired?: (
    request: DoiyApprovalRequest,
    state: DoiyAgentState,
  ) => Promise<{ approved: boolean; reason?: string } | { paused: true }>
  approvalResume?: {
    state: DoiyAgentState
    decision: { approved: boolean; reason?: string }
  }
  allowedWriteTools?: string[]
  initialActivatedSkills?: DoiyActivatedSkillContext[]
}

export interface PipelineResult {
  answer: string
  citations: AgentCitation[]
  runId: string
}

export interface ChatPipeline {
  execute(ctx: PipelineContext): Promise<PipelineResult>
}
