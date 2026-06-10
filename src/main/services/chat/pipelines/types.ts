import type { AgentStreamEventKind, AgentStreamEventPayloadMap, PiAgentStreamEvent, PiToolApprovalRequest } from '@/shared/ipc'
import type { AgentCitation, DoiyActivatedSkillContext } from '../../agent/types'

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
  contextDocumentIds?: string[]
  queryMode?: 'global' | 'focused'
  modelId: string
  runId: string
  thinkingEnabled?: boolean
  wikiWriteback: boolean
  systemPromptAppend?: string
  abortSignal?: AbortSignal
  onEvent?: (event: AgentQueryStreamEvent) => void
  onPiEvent?: (event: PiAgentStreamEvent) => void
  onApprovalRequired?: (
    request: PiToolApprovalRequest,
  ) => Promise<{ approved: boolean; reason?: string }>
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
