export type AgentTaskType =
  | 'query'
  | 'ingest'
  | 'lint'
  | 'extract'
  | 'write'
  | 'verification'
  | 'rebuild_index'

export type AgentTaskStatus =
  | 'queued'
  | 'running'
  | 'succeeded'
  | 'failed'
  | 'cancelled'
  | 'retrying'

export interface AgentError {
  code: string
  message: string
  details?: unknown
}

export interface AgentCitation {
  documentId: string
  documentName?: string
  page?: number
  paragraph?: number
  quote?: string
}

export interface AgentQueryRequest {
  question: string
  contextDocumentIds?: string[]
  mode?: 'global' | 'focused'
}

export interface AgentQueryResult {
  answer: string
  citations: AgentCitation[]
  runId: string
}

export interface AgentJob {
  id: string
  taskType: AgentTaskType
  status: AgentTaskStatus
  payload: Record<string, unknown>
  result?: Record<string, unknown>
  error?: AgentError
  traceId: string
  runId?: string
  attempt: number
  maxAttempts: number
  nextRetryAt?: number
  createdAt: number
  updatedAt: number
  startedAt?: number
  finishedAt?: number
}

export interface AgentTaskStatusChangedPayload {
  jobId: string
  taskType: AgentTaskType
  status: AgentTaskStatus
  updatedAt: number
  errorCode?: string
}

export interface AgentTaskLogAppendedPayload {
  jobId: string
  runId: string
  line: string
  timestamp: number
}

export type AgentQueryStreamUpdateKind =
  | 'agent.query.delta'
  | 'agent.query.meta'
  | 'agent.query.tool.start'
  | 'agent.query.tool.delta'
  | 'agent.query.tool.complete'
  | 'agent.query.tool.error'

export interface AgentQueryStreamUpdate {
  jobId: string
  runId: string
  kind: AgentQueryStreamUpdateKind
  payload: Record<string, unknown>
}

export interface AgentScheduledTaskFiredPayload {
  taskId: string
  taskType: AgentTaskType
  firedAt: number
}

export interface StartAgentJobInput {
  taskType: AgentTaskType
  payload?: Record<string, unknown>
  idempotencyKey?: string
  maxAttempts?: number
}

export interface ListAgentJobsInput {
  status?: AgentTaskStatus
  taskType?: AgentTaskType
  limit?: number
}

export interface AgentJobResult {
  job: AgentJob
}

export interface AgentJobListResult {
  jobs: AgentJob[]
}

export interface CancelAgentJobResult {
  success: boolean
  jobId: string
}
