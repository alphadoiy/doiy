import type { AgentStreamEventKind, AgentStreamEventPayloadMap } from '@/shared/ipc'
import type { AgentCitation } from '../../agent/types'
import type { DoiyApprovalRequest } from '../../agent/runtime'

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
  selectedSkillIds?: string[]
  wikiWriteback: boolean
  abortSignal?: AbortSignal
  onEvent: (event: AgentQueryStreamEvent) => void
  onApprovalRequired?: (request: DoiyApprovalRequest) => Promise<{ approved: boolean; reason?: string }>
}

export interface PipelineResult {
  answer: string
  citations: AgentCitation[]
  runId: string
}

export interface ChatPipeline {
  execute(ctx: PipelineContext): Promise<PipelineResult>
}
