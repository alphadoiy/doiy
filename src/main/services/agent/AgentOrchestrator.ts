import { EventEmitter } from 'node:events'
import { randomUUID } from 'node:crypto'
import { AgentJobQueue } from './AgentJobQueue'
import { AgentQueryEngine } from './AgentQueryEngine'
import type { IngestPipelineService } from '../retrieval/IngestPipelineService'
import type { AgentStreamEventKind, AgentStreamEventPayloadMap } from '@/shared/ipc'
import { appendLogLine, finishRun, markRunningRunsInterrupted, startRun } from './AgentRunLogger'
import { AgentIdempotencyRepository } from './repository/AgentIdempotencyRepository'
import { AgentJobRepository } from './repository/AgentJobRepository'
import { getLogger } from '../logging/LoggerService'
import type {
  AgentJob,
  AgentQueryRequest,
  AgentQueryResult,
  AgentTaskLogAppendedPayload,
  AgentTaskStatusChangedPayload,
  AgentTaskType,
  ListAgentJobsInput,
  StartAgentJobInput,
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

type OrchestratorEvents = {
  statusChanged: (payload: AgentTaskStatusChangedPayload) => void
  logAppended: (payload: AgentTaskLogAppendedPayload) => void
  queryStreamUpdate: (payload: AgentQueryStreamUpdate) => void
}

export class AgentOrchestrator {
  private readonly queue: AgentJobQueue
  private readonly queryEngine: AgentQueryEngine
  private readonly ingestPipeline: IngestPipelineService
  private readonly emitter = new EventEmitter()
  private readonly jobRepo = new AgentJobRepository()
  private readonly idempotencyRepo = new AgentIdempotencyRepository()
  private readonly runAbortControllers = new Map<string, AbortController>()
  private readonly logger = getLogger('agent.orchestrator')

  constructor(queue: AgentJobQueue, queryEngine: AgentQueryEngine, ingestPipeline: IngestPipelineService) {
    this.queue = queue
    this.queryEngine = queryEngine
    this.ingestPipeline = ingestPipeline

    this.queue.setWorker((job) => this.handleJob(job))
    this.queue.onStatusChanged((job) => {
      this.jobRepo.upsert(job)
      this.emitStatus(job)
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
    const payload = input.payload ?? {}
    const idempotencyKey = input.idempotencyKey?.trim()

    if (idempotencyKey) {
      const existingJobId = this.idempotencyRepo.getJobIdByKey(idempotencyKey)
      if (existingJobId) {
        const job = this.queue.get(existingJobId) ?? this.jobRepo.getById(existingJobId)
        if (job) {
          if (!this.queue.get(job.id)) {
            this.queue.restore(job, { enqueue: job.status === 'queued', emit: false })
          }
          return job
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
          if (existing) return existing
        }
      }
    }

    return job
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
      controller.abort('cancelled')
    }
    return this.queue.cancel(jobId)
  }

  async runQuery(request: AgentQueryRequest): Promise<AgentQueryResult> {
    const run = startRun(`query-direct:${randomUUID()}`, 'query', randomUUID())

    try {
      const result = await this.queryEngine.execute(request, run.runId)
      finishRun(run, 'succeeded')
      const line = appendLogLine(run.runId, 'query', 'direct query completed')
      this.emitLog(run.jobId, run.runId, line)
      return result
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error'
      finishRun(run, 'failed', { code: 'AGENT_QUERY_FAILED', message })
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

    try {
      const result = await this.executeByTaskType(job.id, job.taskType, job.payload, run.runId, abortController.signal, (update) => {
        this.emitQueryStreamUpdate({
          jobId: job.id,
          runId: run.runId,
          kind: update.kind,
          payload: update.payload,
        })
      })
      const current = this.queue.get(job.id)

      if (current?.status === 'cancelled') {
        finishRun(run, 'cancelled')
        const line = appendLogLine(run.runId, job.taskType, 'job cancelled')
        this.emitLog(job.id, run.runId, line)
        return { ...result, runId: run.runId }
      }

      finishRun(run, 'succeeded')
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
        const line = appendLogLine(run.runId, job.taskType, 'job cancelled while running')
        this.emitLog(job.id, run.runId, line)
        return undefined
      }

      finishRun(run, 'failed', { code: 'AGENT_JOB_FAILED', message })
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
    abortSignal?: AbortSignal,
    onEvent?: (event: AgentEngineEvent) => void,
  ): Promise<Record<string, unknown>> {
    switch (taskType) {
      case 'query': {
        const request: AgentQueryRequest = {
          question: String(payload.question ?? ''),
          contextDocumentIds: Array.isArray(payload.contextDocumentIds)
            ? payload.contextDocumentIds.filter((v): v is string => typeof v === 'string')
            : undefined,
          mode: payload.mode === 'focused' ? 'focused' : 'global',
        }
        const result = await this.queryEngine.execute(request, runId, {
          abortSignal,
          onEvent,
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
