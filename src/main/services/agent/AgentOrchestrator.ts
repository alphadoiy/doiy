import { EventEmitter } from 'node:events'
import { randomUUID } from 'node:crypto'
import type { App } from 'electron'
import type { AgentJobQueue } from './AgentJobQueue'
import type { AgentQueryEngine } from './AgentQueryEngine'
import { AgentRuntimeStatusRegistry } from './AgentRuntimeStatusRegistry'
import type { IngestPipelineService } from '../retrieval/IngestPipelineService'
import type {
  AgentRuntimeStatusChangedPayload,
  AgentRuntimeStatusListResult,
  AgentStreamEventKind,
  AgentStreamEventPayloadMap,
  PiAgentStreamEvent,
} from '@/shared/ipc'
import { appendLogLine, finishRun, markRunningRunsInterrupted, startRun } from './AgentRunLogger'
import { AgentIdempotencyRepository } from './repository/AgentIdempotencyRepository'
import { AgentJobRepository } from './repository/AgentJobRepository'
import { WikiCompilerService } from '../wiki/WikiCompilerService'
import { getLogger } from '../logging/LoggerService'
import { executePipelineQueryTask } from './queryTaskPipelineExecutor'
import type {
  AgentJob,
  AgentQueryRequest,
  AgentQueryResult,
  AgentTaskLogAppendedPayload,
  AgentTaskStatusChangedPayload,
  AgentTaskType,
  ListAgentJobsInput,
  StartAgentJobInput,
  WikiCleanupJobPayload,
  WikiCompileJobPayload,
  WikiPersistInsightJobPayload,
} from './types'

type AgentEngineEvent = {
  [K in AgentStreamEventKind]: {
    kind: K
    payload: AgentStreamEventPayloadMap[K]
  }
}[AgentStreamEventKind]

type AgentQueryStreamUpdate<K extends AgentStreamEventKind = AgentStreamEventKind> = {
  jobId: string
  runId: string
  kind: K
  payload: AgentStreamEventPayloadMap[K]
}

type StartJobResult = {
  job: AgentJob
  deduped: boolean
}

type OrchestratorEvents = {
  statusChanged: (payload: AgentTaskStatusChangedPayload) => void
  logAppended: (payload: AgentTaskLogAppendedPayload) => void
  queryStreamUpdate: (payload: AgentQueryStreamUpdate) => void
  runtimeStatusChanged: (payload: AgentRuntimeStatusChangedPayload) => void
}

function getStringField(payload: Record<string, unknown>, key: string): string | undefined {
  const value = payload[key]
  return typeof value === 'string' ? value : undefined
}

function resolveSourceId(payload: WikiCompileJobPayload): string | undefined {
  if (typeof payload.sourceId === 'string' && payload.sourceId.trim()) return payload.sourceId
  if (typeof payload.documentId === 'string' && payload.documentId.trim()) return payload.documentId
  return undefined
}

function normalizeWikiSourceSnapshot(payload: WikiCompileJobPayload): WikiCompileJobPayload['sourceSnapshot'] | undefined {
  const snapshot = payload.sourceSnapshot
  if (!snapshot || typeof snapshot !== 'object') return undefined
  if (typeof snapshot.sourceId !== 'string') return undefined
  if (typeof snapshot.sourceName !== 'string') return undefined
  if (typeof snapshot.fileType !== 'string') return undefined
  if (typeof snapshot.text !== 'string') return undefined
  if (typeof snapshot.contentHash !== 'string') return undefined
  if (typeof snapshot.skipped !== 'boolean') return undefined
  if (snapshot.skipReason !== undefined && typeof snapshot.skipReason !== 'string') return undefined
  return {
    sourceId: snapshot.sourceId,
    sourceName: snapshot.sourceName,
    fileType: snapshot.fileType,
    text: snapshot.text,
    contentHash: snapshot.contentHash,
    skipped: snapshot.skipped,
    skipReason: snapshot.skipReason,
  }
}

function normalizeWikiCompilePayload(payload: Record<string, unknown>): {
  sourceId?: string
  contentHash?: string
  trigger?: string
  sourceRunId?: string
  modelId?: string
  sourceSnapshot?: WikiCompileJobPayload['sourceSnapshot']
} {
  const wikiPayload = payload as WikiCompileJobPayload
  return {
    sourceId: resolveSourceId(wikiPayload),
    contentHash: getStringField(payload, 'contentHash'),
    trigger: getStringField(payload, 'trigger'),
    sourceRunId: getStringField(payload, 'sourceRunId'),
    modelId: getStringField(payload, 'modelId'),
    sourceSnapshot: normalizeWikiSourceSnapshot(wikiPayload),
  }
}

function normalizeWikiPersistInsightPayload(payload: Record<string, unknown>): {
  question: string
  answer: string
  trigger?: string
  sourceRunId?: string
  modelId?: string
} {
  const wikiPayload = payload as WikiPersistInsightJobPayload
  const question = String(wikiPayload.question ?? wikiPayload.topic ?? '').trim()
  const answer = String(wikiPayload.answer ?? wikiPayload.answerSummary ?? '').trim()
  return {
    question,
    answer,
    trigger: getStringField(payload, 'trigger'),
    sourceRunId: getStringField(payload, 'sourceRunId'),
    modelId: getStringField(payload, 'modelId'),
  }
}

function normalizeWikiCleanupPayload(payload: Record<string, unknown>): {
  sourceId: string
  sourceName: string
  trigger?: string
  sourceRunId?: string
  modelId?: string
} {
  const wikiPayload = payload as WikiCleanupJobPayload
  const sourceId = String(wikiPayload.sourceId ?? '').trim()
  const sourceName = String(wikiPayload.sourceName ?? sourceId).trim()
  return {
    sourceId,
    sourceName,
    trigger: getStringField(payload, 'trigger'),
    sourceRunId: getStringField(payload, 'sourceRunId'),
    modelId: getStringField(payload, 'modelId'),
  }
}

export class AgentOrchestrator {
  private readonly app: App
  private readonly queue: AgentJobQueue
  private readonly queryEngine: AgentQueryEngine
  private readonly ingestPipeline: IngestPipelineService
  private readonly emitter = new EventEmitter()
  private readonly jobRepo = new AgentJobRepository()
  private readonly idempotencyRepo = new AgentIdempotencyRepository()
  private readonly runtimeStatusRegistry = new AgentRuntimeStatusRegistry()
  private readonly runAbortControllers = new Map<string, AbortController>()
  private readonly logger = getLogger('agent.orchestrator')
  private readonly wikiCompiler: WikiCompilerService

  constructor(app: App, queue: AgentJobQueue, queryEngine: AgentQueryEngine, ingestPipeline: IngestPipelineService) {
    this.app = app
    this.queue = queue
    this.queryEngine = queryEngine
    this.ingestPipeline = ingestPipeline
    this.wikiCompiler = new WikiCompilerService(app)

    this.queue.setWorker((job) => this.handleJob(job))
    this.queue.onStatusChanged((job) => {
      this.jobRepo.upsert(job)
      this.emitStatus(job)
    })
    this.runtimeStatusRegistry.onStatusChanged((payload) => {
      this.emitter.emit('runtimeStatusChanged', payload)
    })
  }

  recoverPersistedJobs(): void {
    markRunningRunsInterrupted()
    this.jobRepo.resetInFlightToQueued(Date.now())

    const rows = this.jobRepo.listAllForRecovery()

    this.queue.clear()

    for (const job of rows) {
      this.queue.restore(job, {
        enqueue: job.status === 'queued',
        emit: false,
      })
    }
  }

  startJob(input: StartAgentJobInput): AgentJob {
    return this.startJobWithMeta(input).job
  }

  startJobWithMeta(input: StartAgentJobInput): StartJobResult {
    const payload = input.payload ?? {}
    const idempotencyKey = input.idempotencyKey?.trim()

    if (idempotencyKey) {
      const existingJobId = this.idempotencyRepo.getJobIdByKey(idempotencyKey)
      if (existingJobId) {
        const job = this.queue.get(existingJobId) ?? this.jobRepo.getById(existingJobId)
        if (job) {
          const shouldReuse = job.status !== 'failed' && job.status !== 'cancelled'
          if (shouldReuse) {
            if (!this.queue.get(job.id)) {
              this.queue.restore(job, { enqueue: job.status === 'queued', emit: false })
            }
            return { job, deduped: true }
          }
        }
      }
    }

    const job = this.queue.enqueue(input.taskType, payload, {
      maxAttempts: input.maxAttempts,
    })

    if (idempotencyKey) {
      try {
        this.idempotencyRepo.saveMapping(idempotencyKey, job.id)
      } catch {
        const existingJobId = this.idempotencyRepo.getJobIdByKey(idempotencyKey)
        if (existingJobId) {
          const existing = this.queue.get(existingJobId) ?? this.jobRepo.getById(existingJobId)
          if (existing) return { job: existing, deduped: true }
        }
      }
    }

    return { job, deduped: false }
  }

  getJob(jobId: string): AgentJob | null {
    return this.queue.get(jobId)
  }

  listJobs(input?: ListAgentJobsInput): AgentJob[] {
    return this.queue.list({
      status: input?.status,
      taskType: input?.taskType,
      limit: input?.limit,
    })
  }

  cancelJob(jobId: string): boolean {
    const controller = this.runAbortControllers.get(jobId)
    if (controller) {
      this.runtimeStatusRegistry.markCancellingByJobId(jobId)
      controller.abort('cancelled')
    }
    return this.queue.cancel(jobId)
  }

  async runQuery(request: AgentQueryRequest): Promise<AgentQueryResult> {
    const run = startRun(`query-direct:${randomUUID()}`, 'query', randomUUID())
    this.runtimeStatusRegistry.start({
      jobId: run.jobId,
      operationId: run.runId,
      runId: run.runId,
      taskType: 'query',
    })

    try {
      const result = await this.queryEngine.execute(request, run.runId, {
        onPiEvent: (event) => this.runtimeStatusRegistry.handlePiEvent({
          jobId: run.jobId,
          operationId: run.runId,
          runId: run.runId,
          taskType: 'query',
        }, event),
      })
      finishRun(run, 'succeeded')
      this.runtimeStatusRegistry.markTerminalByJobId(run.jobId, 'succeeded')
      const line = appendLogLine(run.runId, 'query', 'direct query completed')
      this.emitLog(run.jobId, run.runId, line)
      return result
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error'
      finishRun(run, 'failed', { code: 'AGENT_QUERY_FAILED', message })
      this.runtimeStatusRegistry.markTerminalByJobId(run.jobId, 'failed', {
        code: 'AGENT_QUERY_FAILED',
        message,
      })
      const line = appendLogLine(run.runId, 'query', `direct query failed: ${message}`)
      this.emitLog(run.jobId, run.runId, line)
      throw error
    }
  }

  onStatusChanged(listener: OrchestratorEvents['statusChanged']): () => void {
    this.emitter.on('statusChanged', listener)
    return () => this.emitter.off('statusChanged', listener)
  }

  onLogAppended(listener: OrchestratorEvents['logAppended']): () => void {
    this.emitter.on('logAppended', listener)
    return () => this.emitter.off('logAppended', listener)
  }

  onQueryStreamUpdate(listener: OrchestratorEvents['queryStreamUpdate']): () => void {
    this.emitter.on('queryStreamUpdate', listener)
    return () => this.emitter.off('queryStreamUpdate', listener)
  }

  onRuntimeStatusChanged(listener: OrchestratorEvents['runtimeStatusChanged']): () => void {
    this.emitter.on('runtimeStatusChanged', listener)
    return () => this.emitter.off('runtimeStatusChanged', listener)
  }

  getRuntimeStatus(): AgentRuntimeStatusListResult {
    return this.runtimeStatusRegistry.list()
  }

  private emitStatus(job: AgentJob): void {
    const payload: AgentTaskStatusChangedPayload = {
      jobId: job.id,
      taskType: job.taskType,
      status: job.status,
      updatedAt: job.updatedAt,
      errorCode: job.error?.code,
    }
    this.emitter.emit('statusChanged', payload)
  }

  private emitLog(jobId: string, runId: string, line: string): void {
    const payload: AgentTaskLogAppendedPayload = {
      jobId,
      runId,
      line,
      timestamp: Date.now(),
    }
    this.emitter.emit('logAppended', payload)
  }

  private emitQueryStreamUpdate<K extends AgentStreamEventKind>(payload: AgentQueryStreamUpdate<K>): void {
    this.emitter.emit('queryStreamUpdate', payload)
  }

  private async handleJob(job: AgentJob): Promise<Record<string, unknown> | undefined> {
    const run = startRun(job.id, job.taskType, job.traceId)
    if (job.taskType === 'ingest') {
      this.logger.info({
        jobId: job.id,
        runId: run.runId,
        documentId: typeof job.payload.documentId === 'string' ? job.payload.documentId : undefined,
        targetContentVersion: typeof job.payload.targetContentVersion === 'string' ? job.payload.targetContentVersion : undefined,
      }, 'ingest job started')
    }
    const abortController = new AbortController()
    this.runAbortControllers.set(job.id, abortController)
    job.runId = run.runId
    job.updatedAt = Date.now()
    this.jobRepo.upsert(job)
    this.runtimeStatusRegistry.start({
      jobId: job.id,
      metadata: { traceId: job.traceId },
      operationId: run.runId,
      runId: run.runId,
      taskType: job.taskType,
    })

    try {
      const result = await this.executeByTaskType(job.id, job.taskType, job.payload, run.runId, job.traceId, abortController.signal, (update) => {
        this.emitQueryStreamUpdate({
          jobId: job.id,
          runId: run.runId,
          kind: update.kind,
          payload: update.payload,
        })
      }, (event) => {
        this.emitQueryStreamUpdate({
          jobId: job.id,
          runId: run.runId,
          kind: 'agent.query.pi.event',
          payload: { event },
        })
        this.runtimeStatusRegistry.handlePiEvent({
          jobId: job.id,
          metadata: { traceId: job.traceId },
          operationId: run.runId,
          runId: run.runId,
          taskType: job.taskType,
        }, event)
      })
      const current = this.queue.get(job.id)

      if (current?.status === 'cancelled') {
        finishRun(run, 'cancelled')
        this.runtimeStatusRegistry.markTerminalByJobId(job.id, 'cancelled')
        const line = appendLogLine(run.runId, job.taskType, 'job cancelled')
        this.emitLog(job.id, run.runId, line)
        return { ...result, runId: run.runId }
      }

      finishRun(run, 'succeeded')
      this.runtimeStatusRegistry.markTerminalByJobId(job.id, 'succeeded')
      if (job.taskType === 'ingest') {
        this.logger.info({
          jobId: job.id,
          runId: run.runId,
          documentId: typeof job.payload.documentId === 'string' ? job.payload.documentId : undefined,
        }, 'ingest job completed')
      }
      const line = appendLogLine(run.runId, job.taskType, 'job completed')
      this.emitLog(job.id, run.runId, line)
      return { ...result, runId: run.runId }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error'
      const current = this.queue.get(job.id)

      if (current?.status === 'cancelled') {
        finishRun(run, 'cancelled')
        this.runtimeStatusRegistry.markTerminalByJobId(job.id, 'cancelled')
        const line = appendLogLine(run.runId, job.taskType, 'job cancelled while running')
        this.emitLog(job.id, run.runId, line)
        return undefined
      }

      finishRun(run, 'failed', { code: 'AGENT_JOB_FAILED', message })
      this.runtimeStatusRegistry.markTerminalByJobId(job.id, 'failed', {
        code: 'AGENT_JOB_FAILED',
        message,
      })
      if (job.taskType === 'ingest' && typeof job.payload.documentId === 'string') {
        this.ingestPipeline.markFailed(job.payload.documentId, message, job.id)
        this.logger.error({
          jobId: job.id,
          runId: run.runId,
          documentId: job.payload.documentId,
          errorMessage: message,
        }, 'ingest job failed')
      }
      const line = appendLogLine(run.runId, job.taskType, `job failed: ${message}`)
      this.emitLog(job.id, run.runId, line)
      throw error
    } finally {
      this.runAbortControllers.delete(job.id)
    }
  }

  private async executeByTaskType(
    jobId: string,
    taskType: AgentTaskType,
    payload: Record<string, unknown>,
    runId: string,
    traceId: string,
    abortSignal?: AbortSignal,
    onEvent?: (event: AgentEngineEvent) => void,
    onPiEvent?: (event: PiAgentStreamEvent) => void,
  ): Promise<Record<string, unknown>> {
    switch (taskType) {
      case 'query': {
        const pipelineResult = await executePipelineQueryTask({
          app: this.app,
          payload,
          runId,
          abortSignal,
          onEvent,
          onPiEvent,
        })
        if (pipelineResult) {
          return pipelineResult as unknown as Record<string, unknown>
        }

        const request: AgentQueryRequest = {
          question: String(payload.question ?? ''),
          contextDocumentIds: Array.isArray(payload.contextDocumentIds)
            ? payload.contextDocumentIds.filter((v): v is string => typeof v === 'string')
            : undefined,
          mode: payload.mode === 'focused' ? 'focused' : 'global',
          selectedSkillIds: Array.isArray(payload.selectedSkillIds)
            ? payload.selectedSkillIds.filter((v): v is string => typeof v === 'string')
            : undefined,
        }
        const result = await this.queryEngine.execute(request, runId, {
          abortSignal,
          onEvent,
          onPiEvent,
        })
        return result as unknown as Record<string, unknown>
      }
      case 'lint':
        return { message: 'Lint flow placeholder: wiki consistency checks queued.' }
      case 'ingest':
        return await this.ingestPipeline.ingestDocument({
          documentId: String(payload.documentId ?? ''),
          targetContentVersion: typeof payload.targetContentVersion === 'string'
            ? payload.targetContentVersion
            : undefined,
          activeJobId: jobId,
        }) as unknown as Record<string, unknown>
      case 'extract':
        return { message: 'Memory extraction placeholder executed.' }
      case 'write':
        return { message: 'Write assistant placeholder executed.' }
      case 'verification':
        return { verdict: 'PARTIAL', message: 'Verification agent placeholder executed.' }
      case 'wiki_compile': {
        const normalized = normalizeWikiCompilePayload(payload)
        if (!normalized.sourceId) {
          return {
            status: 'skipped',
            message: 'Missing sourceId',
            indexUpdated: false,
            errorCode: 'WIKI_SOURCE_ID_REQUIRED',
          }
        }

        const result = await this.wikiCompiler.compileSource({
          sourceId: normalized.sourceId,
          jobId,
          traceId,
          contentHash: normalized.contentHash,
          trigger: normalized.trigger,
          sourceRunId: normalized.sourceRunId,
          modelId: normalized.modelId,
          sourceSnapshot: normalized.sourceSnapshot,
          runId,
          abortSignal,
          onEvent,
        })
        return result as unknown as Record<string, unknown>
      }
      case 'wiki_persist_insight': {
        const normalized = normalizeWikiPersistInsightPayload(payload)
        if (!normalized.question || !normalized.answer) {
          return {
            status: 'skipped',
            message: 'Missing question or answer',
            indexUpdated: false,
            errorCode: 'WIKI_WRITEBACK_INPUT_REQUIRED',
          }
        }
        const result = await this.wikiCompiler.persistInsight({
          question: normalized.question,
          answer: normalized.answer,
          jobId,
          traceId,
          trigger: normalized.trigger,
          sourceRunId: normalized.sourceRunId,
          modelId: normalized.modelId,
          runId,
          abortSignal,
          onEvent,
        })
        return result as unknown as Record<string, unknown>
      }
      case 'wiki_cleanup': {
        const normalized = normalizeWikiCleanupPayload(payload)
        if (!normalized.sourceId) {
          return {
            status: 'skipped',
            message: 'Missing sourceId',
            indexUpdated: false,
            errorCode: 'WIKI_SOURCE_ID_REQUIRED',
          }
        }
        const result = await this.wikiCompiler.cleanupDeletedSource({
          sourceId: normalized.sourceId,
          sourceName: normalized.sourceName || normalized.sourceId,
          jobId,
          traceId,
          trigger: normalized.trigger,
          sourceRunId: normalized.sourceRunId,
          modelId: normalized.modelId,
          runId,
          abortSignal,
          onEvent,
        })
        return result as unknown as Record<string, unknown>
      }
      case 'rebuild_index':
        {
          const { getAllDocuments } = await import('../knowledge')
          const results = []
          for (const document of getAllDocuments()) {
            const targetContentVersion = typeof payload.targetContentVersion === 'string'
              ? payload.targetContentVersion
              : undefined
            const result = await this.ingestPipeline.ingestDocument({
              documentId: document.id,
              targetContentVersion,
            })
            results.push(result)
          }
          return { count: results.length }
        }
      default:
        throw new Error(`Unsupported task type: ${taskType}`)
    }
  }
}
