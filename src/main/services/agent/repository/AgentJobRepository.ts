import { getDatabase } from '../../database'
import type { AgentJob, AgentTaskType } from '../types'

interface AgentJobRow {
  id: string
  task_type: AgentTaskType
  status: AgentJob['status']
  payload_json: string
  result_json: string | null
  error_code: string | null
  error_message: string | null
  trace_id: string
  run_id: string | null
  attempt: number | null
  max_attempts: number | null
  next_retry_at: number | null
  created_at: number
  updated_at: number
  started_at: number | null
  finished_at: number | null
}

export class AgentJobRepository {
  upsert(job: AgentJob): void {
    const db = getDatabase()
    db.prepare(`
      INSERT INTO agent_jobs (
        id,
        task_type,
        status,
        payload_json,
        result_json,
        error_code,
        error_message,
        trace_id,
        run_id,
        attempt,
        max_attempts,
        next_retry_at,
        created_at,
        updated_at,
        started_at,
        finished_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        task_type = excluded.task_type,
        status = excluded.status,
        payload_json = excluded.payload_json,
        result_json = excluded.result_json,
        error_code = excluded.error_code,
        error_message = excluded.error_message,
        trace_id = excluded.trace_id,
        run_id = excluded.run_id,
        attempt = excluded.attempt,
        max_attempts = excluded.max_attempts,
        next_retry_at = excluded.next_retry_at,
        created_at = excluded.created_at,
        updated_at = excluded.updated_at,
        started_at = excluded.started_at,
        finished_at = excluded.finished_at
    `).run(
      job.id,
      job.taskType,
      job.status,
      JSON.stringify(job.payload ?? {}),
      job.result ? JSON.stringify(job.result) : null,
      job.error?.code ?? null,
      job.error?.message ?? null,
      job.traceId,
      job.runId ?? null,
      job.attempt,
      job.maxAttempts,
      job.nextRetryAt ?? null,
      job.createdAt,
      job.updatedAt,
      job.startedAt ?? null,
      job.finishedAt ?? null,
    )
  }

  getById(jobId: string): AgentJob | null {
    const db = getDatabase()
    const row = db.prepare(`
      SELECT
        id,
        task_type,
        status,
        payload_json,
        result_json,
        error_code,
        error_message,
        trace_id,
        run_id,
        attempt,
        max_attempts,
        next_retry_at,
        created_at,
        updated_at,
        started_at,
        finished_at
      FROM agent_jobs
      WHERE id = ?
      LIMIT 1
    `).get(jobId) as AgentJobRow | undefined

    return row ? this.mapRow(row) : null
  }

  listAllForRecovery(): AgentJob[] {
    const db = getDatabase()
    const rows = db.prepare(`
      SELECT
        id,
        task_type,
        status,
        payload_json,
        result_json,
        error_code,
        error_message,
        trace_id,
        run_id,
        attempt,
        max_attempts,
        next_retry_at,
        created_at,
        updated_at,
        started_at,
        finished_at
      FROM agent_jobs
      ORDER BY created_at ASC
    `).all() as AgentJobRow[]

    return rows.map((row) => this.mapRow(row))
  }

  resetInFlightToQueued(now: number): void {
    const db = getDatabase()
    db.prepare(`
      UPDATE agent_jobs
      SET status = 'queued',
          error_code = NULL,
          error_message = NULL,
          started_at = NULL,
          finished_at = NULL,
          next_retry_at = NULL,
          updated_at = ?
      WHERE status IN ('running', 'retrying')
    `).run(now)
  }

  private mapRow(row: AgentJobRow): AgentJob {
    return {
      id: row.id,
      taskType: row.task_type,
      status: row.status,
      payload: this.parseJson(row.payload_json),
      result: row.result_json ? this.parseJson(row.result_json) : undefined,
      error: row.error_code
        ? {
            code: row.error_code,
            message: row.error_message ?? 'Unknown error',
          }
        : undefined,
      traceId: row.trace_id,
      runId: row.run_id ?? undefined,
      attempt: Math.max(0, row.attempt ?? 0),
      maxAttempts: Math.max(1, row.max_attempts ?? 1),
      nextRetryAt: row.next_retry_at ?? undefined,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      startedAt: row.started_at ?? undefined,
      finishedAt: row.finished_at ?? undefined,
    }
  }

  private parseJson(input: string): Record<string, unknown> {
    try {
      const parsed = JSON.parse(input) as unknown
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>
      }
      return {}
    } catch {
      return {}
    }
  }
}
