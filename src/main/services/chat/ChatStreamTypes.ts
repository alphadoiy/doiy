import type { AgentHarness, AgentMessage } from '@earendil-works/pi-agent-core'
import type {
  ChatMessagePart,
  ChatPipelineMode,
  ChatStreamEvent,
  ChatStreamMutation,
  ChatToolApproval,
  PiAgentStreamEvent,
} from '@/shared/ipc'

export type EmitChatStreamEvent = (event: ChatStreamEvent) => void

export type PendingChatApproval = {
  approval: ChatToolApproval
  resolve: (decision: { approved: boolean; remember?: boolean; reason?: string }) => void
}

export type ActiveChatStream = {
  streamId: string
  sessionId: string
  messageId: string
  userMessageId: string
  runId: string
  turnId: string
  operationId: string
  mode: ChatPipelineMode
  model: string
  controller: AbortController
  seq: number
  cancelled: boolean
  paused?: boolean
  clientViewId?: string
  activeToolNames: Set<string>
  // In-memory assistant parts updated for every delta; persisted at structural boundaries.
  assistantParts: ChatMessagePart[]
  approvedToolApprovalKeys: Set<string>
  blockedToolCallReasons: Map<string, string>
  agentTranscript: AgentMessage[]
  toolOperationIds: Map<string, string>
  approvalOperationIds: Map<string, string>
  streamOperationFinalized?: boolean
  runtimeSessionDiscarded?: boolean
  lastAssistantStopReason?: string | null
  streamAbortError?: { code: string; message: string }
  pendingApproval?: PendingChatApproval
  debugLogPath?: string
}

export type ChatHarnessSession = {
  configKey: string
  harness: AgentHarness
  historyMessageCount: number
  reused: boolean
  toolNames: string[]
}

export type EmitPiAgentEvent = (
  active: ActiveChatStream,
  event: PiAgentStreamEvent,
  mutations: ChatStreamMutation[],
) => void
