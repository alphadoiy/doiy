import type {
  AgentStreamEventKind,
  AgentStreamEventPayloadMap,
  AgentQueryResult,
} from './ipc'

export type WorkerRequestId = string

// ── DB Proxy Protocol (shared between both workers) ────────────────────────────

export type DbProxyRequest = {
  type: 'db-request'
  requestId: string
  method: string
  args: unknown[]
}

export type DbProxyResponse = {
  type: 'db-response'
  requestId: string
  result?: unknown
  error?: string
}

// ── Agent Worker Protocol ──────────────────────────────────────────────────────

export type AgentWorkerQueryParams = {
  question: string
  contextDocumentIds?: string[]
  mode?: 'global' | 'focused'
  runId: string
  skipKnowledgeRetrieval?: boolean
  systemPrompt?: string
  modelId?: string
  modelMessages?: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>
}

export type AgentWorkerStreamEvent = {
  kind: AgentStreamEventKind
  payload: AgentStreamEventPayloadMap[AgentStreamEventKind]
}

export type AgentWorkerRequest =
  | { type: 'execute-query'; id: WorkerRequestId; params: AgentWorkerQueryParams }
  | { type: 'cancel-query'; id: WorkerRequestId }
  | { type: 'init'; dbPath: string; userDataPath: string; cwd: string; providerToken?: string | null }
  | { type: 'update-provider-token'; providerToken?: string | null }

export type AgentWorkerResponse =
  | { type: 'stream-event'; id: WorkerRequestId; event: AgentWorkerStreamEvent }
  | { type: 'query-complete'; id: WorkerRequestId; result: AgentQueryResult }
  | { type: 'query-error'; id: WorkerRequestId; error: { code: string; message: string } }
  | { type: 'ready' }
  | DbProxyRequest
