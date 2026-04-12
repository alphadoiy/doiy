import { getDatabase } from '../../database'

export class AgentRunRepository {
  start(runId: string, jobId: string, taskType: string, traceId: string, startedAt: number): void {
    const db = getDatabase()
    db.prepare(`
      INSERT INTO agent_runs (id, job_id, task_type, status, trace_id, started_at, finished_at, error_code, error_message)
      VALUES (?, ?, ?, ?, ?, ?, NULL, NULL, NULL)
    `).run(runId, jobId, taskType, 'running', traceId, startedAt)
  }

  finish(
    runId: string,
    status: 'succeeded' | 'failed' | 'cancelled',
    finishedAt: number,
    error?: { code: string; message: string },
  ): void {
    const db = getDatabase()
    db.prepare(`
      UPDATE agent_runs
      SET status = ?, finished_at = ?, error_code = ?, error_message = ?
      WHERE id = ?
    `).run(status, finishedAt, error?.code ?? null, error?.message ?? null, runId)
  }

  markRunningInterrupted(now: number): number {
    const db = getDatabase()
    const result = db.prepare(`
      UPDATE agent_runs
      SET status = ?,
          finished_at = ?,
          error_code = ?,
          error_message = ?
      WHERE status = ?
    `).run(
      'failed',
      now,
      'AGENT_RUN_INTERRUPTED',
      'Application stopped before run completed.',
      'running',
    )

    return Number(result.changes ?? 0)
  }
}
