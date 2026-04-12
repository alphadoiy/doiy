import { EventEmitter } from 'node:events'
import { randomUUID } from 'node:crypto'
import type { AgentError, AgentJob, AgentTaskStatus, AgentTaskType } from './types'

const DEFAULT_CONCURRENCY = 2
const DEFAULT_MAX_ATTEMPTS = 1
const RETRY_BASE_DELAY_MS = 1_000
const RETRY_MAX_DELAY_MS = 30_000

type JobWorker = (job: AgentJob) => Promise<Record<string, unknown> | undefined>

interface QueueEvents {
  statusChanged: (job: AgentJob) => void
}

interface RestoreOptions {
  enqueue?: boolean
  emit?: boolean
}

interface EnqueueOptions {
  maxAttempts?: number
}

function createBaseJob(
  taskType: AgentTaskType,
  payload: Record<string, unknown>,
  options?: EnqueueOptions,
): AgentJob {
  const now = Date.now()
  return {
    id: randomUUID(),
    taskType,
    status: 'queued',
    payload,
    traceId: randomUUID(),
    attempt: 0,
    maxAttempts: Math.max(1, options?.maxAttempts ?? DEFAULT_MAX_ATTEMPTS),
    createdAt: now,
    updatedAt: now,
  }
}

function computeRetryDelayMs(attempt: number): number {
  const exponential = Math.min(RETRY_MAX_DELAY_MS, RETRY_BASE_DELAY_MS * 2 ** Math.max(0, attempt - 1))
  const jitter = Math.floor(Math.random() * 250)
  return exponential + jitter
}

export class AgentJobQueue {
  private readonly jobs = new Map<string, AgentJob>()
  private readonly pending: string[] = []
  private readonly emitter = new EventEmitter()
  private readonly concurrency: number
  private readonly retryTimers = new Map<string, ReturnType<typeof setTimeout>>()
  private running = 0
  private worker: JobWorker | null = null

  constructor(concurrency = DEFAULT_CONCURRENCY) {
    this.concurrency = Math.max(1, concurrency)
  }

  setWorker(worker: JobWorker): void {
    this.worker = worker
    this.kick()
  }

  enqueue(
    taskType: AgentTaskType,
    payload: Record<string, unknown> = {},
    options?: EnqueueOptions,
  ): AgentJob {
    const job = createBaseJob(taskType, payload, options)
    this.jobs.set(job.id, job)
    this.pending.push(job.id)
    this.emitStatus(job)
    this.kick()
    return job
  }

  restore(job: AgentJob, options?: RestoreOptions): AgentJob {
    const shouldEnqueue = options?.enqueue ?? job.status === 'queued'
    const shouldEmit = options?.emit ?? false

    this.jobs.set(job.id, { ...job })

    if (shouldEnqueue && !this.pending.includes(job.id)) {
      this.pending.push(job.id)
    }

    if (job.status === 'retrying') {
      const now = Date.now()
      const delay = Math.max(0, (job.nextRetryAt ?? now) - now)
      this.scheduleRetry(job.id, delay)
    }

    if (shouldEmit) {
      this.emitStatus(job)
    }

    this.kick()
    return job
  }

  clear(): void {
    for (const timer of this.retryTimers.values()) {
      clearTimeout(timer)
    }
    this.retryTimers.clear()
    this.jobs.clear()
    this.pending.length = 0
    this.running = 0
  }

  cancel(jobId: string): boolean {
    const job = this.jobs.get(jobId)
    if (!job) return false
    if (job.status === 'succeeded' || job.status === 'failed' || job.status === 'cancelled') {
      return false
    }

    const pendingIndex = this.pending.indexOf(jobId)
    if (pendingIndex >= 0) {
      this.pending.splice(pendingIndex, 1)
    }

    const retryTimer = this.retryTimers.get(jobId)
    if (retryTimer) {
      clearTimeout(retryTimer)
      this.retryTimers.delete(jobId)
    }

    job.status = 'cancelled'
    job.updatedAt = Date.now()
    job.finishedAt = job.updatedAt
    this.jobs.set(jobId, job)
    this.emitStatus(job)
    return true
  }

  get(jobId: string): AgentJob | null {
    return this.jobs.get(jobId) ?? null
  }

  list(filters?: { status?: AgentTaskStatus; taskType?: AgentTaskType; limit?: number }): AgentJob[] {
    let items = Array.from(this.jobs.values()).sort((a, b) => b.createdAt - a.createdAt)

    if (filters?.status) {
      items = items.filter((job) => job.status === filters.status)
    }

    if (filters?.taskType) {
      items = items.filter((job) => job.taskType === filters.taskType)
    }

    if (filters?.limit && filters.limit > 0) {
      items = items.slice(0, filters.limit)
    }

    return items
  }

  onStatusChanged(listener: QueueEvents['statusChanged']): () => void {
    this.emitter.on('statusChanged', listener)
    return () => this.emitter.off('statusChanged', listener)
  }

  private scheduleRetry(jobId: string, delayMs: number): void {
    const existing = this.retryTimers.get(jobId)
    if (existing) {
      clearTimeout(existing)
    }

    const timer = setTimeout(() => {
      this.retryTimers.delete(jobId)
      const current = this.jobs.get(jobId)
      if (!current || current.status !== 'retrying') return

      current.status = 'queued'
      current.nextRetryAt = undefined
      current.updatedAt = Date.now()
      this.jobs.set(jobId, current)

      if (!this.pending.includes(jobId)) {
        this.pending.push(jobId)
      }

      this.emitStatus(current)
      this.kick()
    }, Math.max(0, delayMs))

    this.retryTimers.set(jobId, timer)
  }

  private kick(): void {
    if (!this.worker) return

    while (this.running < this.concurrency && this.pending.length > 0) {
      const jobId = this.pending.shift()
      if (!jobId) return

      const job = this.jobs.get(jobId)
      if (!job) continue
      if (job.status !== 'queued') continue

      this.running += 1
      this.runJob(job)
        .catch(() => undefined)
        .finally(() => {
          this.running = Math.max(0, this.running - 1)
          this.kick()
        })
    }
  }

  private async runJob(job: AgentJob): Promise<void> {
    if (!this.worker) return

    job.status = 'running'
    job.startedAt = Date.now()
    job.updatedAt = job.startedAt
    job.error = undefined
    job.nextRetryAt = undefined
    this.jobs.set(job.id, job)
    this.emitStatus(job)

    try {
      const result = await this.worker(job)
      const current = this.jobs.get(job.id)
      if (!current || current.status === 'cancelled') return

      current.status = 'succeeded'
      current.result = result
      current.finishedAt = Date.now()
      current.updatedAt = current.finishedAt
      current.error = undefined
      current.nextRetryAt = undefined
      this.jobs.set(current.id, current)
      this.emitStatus(current)
    } catch (error) {
      const current = this.jobs.get(job.id)
      if (!current || current.status === 'cancelled') return

      const err: AgentError = {
        code: 'AGENT_JOB_FAILED',
        message: error instanceof Error ? error.message : 'Unknown error',
      }

      const nextAttempt = current.attempt + 1
      current.attempt = nextAttempt
      current.error = err

      if (nextAttempt < current.maxAttempts) {
        const delayMs = computeRetryDelayMs(nextAttempt)
        const retryAt = Date.now() + delayMs

        current.status = 'retrying'
        current.nextRetryAt = retryAt
        current.updatedAt = Date.now()
        current.finishedAt = undefined
        this.jobs.set(current.id, current)
        this.emitStatus(current)
        this.scheduleRetry(current.id, delayMs)
        return
      }

      current.status = 'failed'
      current.finishedAt = Date.now()
      current.updatedAt = current.finishedAt
      current.nextRetryAt = undefined
      this.jobs.set(current.id, current)
      this.emitStatus(current)
    }
  }

  private emitStatus(job: AgentJob): void {
    this.emitter.emit('statusChanged', { ...job })
  }
}
