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

export type AgentWorkerResponse =
  | { type: 'stream-event'; id: WorkerRequestId; event: AgentWorkerStreamEvent }
  | { type: 'query-complete'; id: WorkerRequestId; result: AgentQueryResult }
  | { type: 'query-error'; id: WorkerRequestId; error: { code: string; message: string } }
  | { type: 'ready' }
  | DbProxyRequest

// ── Ingest Worker Protocol ─────────────────────────────────────────────────────

export type IngestWorkerParams = {
  documentId: string
  documentPath: string
  documentName: string
  fileType: string
  targetContentVersion?: string
  activeJobId?: string
}

export type IngestWorkerChunk = {
  id: string
  documentId: string
  documentName: string
  chunkIndex: number
  chunkIdentity: string
  regionType: 'page' | 'section'
  regionKey: string
  regionHash: string
  content: string
  contentHash: string
  charCount: number
  tokenCount: number
  startOffset: number
  endOffset: number
  offsetScope: 'document' | 'region'
  page?: number
  paragraph?: number
  sectionTitle?: string
}

export type IngestWorkerEmbedding = {
  chunkId: string
  modelName: string
  vector: number[]
}

export type IngestWorkerRequest =
  | { type: 'ingest-document'; id: WorkerRequestId; params: IngestWorkerParams }
  | { type: 'cancel-ingest'; id: WorkerRequestId }
  | { type: 'init'; dbPath: string; userDataPath: string }

export type IngestWorkerResponse =
  | { type: 'ingest-progress'; id: WorkerRequestId; stage: string; detail?: string }
  | { type: 'ingest-complete'; id: WorkerRequestId; chunks: IngestWorkerChunk[]; embeddings: IngestWorkerEmbedding[]; contentVersion: string }
  | { type: 'ingest-error'; id: WorkerRequestId; error: { code: string; message: string } }
  | { type: 'ready' }
  | DbProxyRequest
