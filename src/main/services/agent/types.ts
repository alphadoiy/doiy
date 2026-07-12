export type AgentTaskType =
  | 'query'
  | 'ingest'
  | 'lint'
  | 'extract'
  | 'write'
  | 'verification'
  | 'rebuild_index'
  | 'wiki_compile'
  | 'wiki_cleanup'
  | 'wiki_persist_insight'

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
  chunkId?: string
  documentId: string
  documentName?: string
  startOffset?: number
  endOffset?: number
  offsetScope?: 'document' | 'region'
  page?: number
  paragraph?: number
  quote?: string
}

export interface AgentQueryRequest {
  question: string
  contextDocumentIds?: string[]
  mode?: 'global' | 'focused'
  selectedSkillIds?: string[]
}

export interface AgentQueryResult {
  answer: string
  citations: AgentCitation[]
  runId: string
}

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

export interface DoiyActivatedSkillContext {
  slug: string
  name: string
  description?: string
  activatedAt: number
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

export interface WikiCompileJobPayload {
  sourceId?: string
  documentId?: string
  contentHash?: string
  trigger?: string
  sourceRunId?: string
  modelId?: string
  sourceSnapshot?: {
    sourceId: string
    sourceName: string
    fileType: string
    text: string
    contentHash: string
    skipped: boolean
    skipReason?: string
  }
}

export interface WikiPersistInsightJobPayload {
  question?: string
  topic?: string
  answer?: string
  answerSummary?: string
  trigger?: string
  sourceRunId?: string
  modelId?: string
}

export interface WikiCleanupJobPayload {
  sourceId?: string
  sourceName?: string
  trigger?: string
  sourceRunId?: string
  modelId?: string
}
