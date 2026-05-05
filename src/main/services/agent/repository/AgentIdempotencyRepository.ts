import { getDatabase } from '../../database'

export class AgentIdempotencyRepository {
  getJobIdByKey(idempotencyKey: string): string | null {
    const db = getDatabase()
    const row = db.prepare(`
      SELECT job_id
      FROM agent_job_idempotency
      WHERE idempotency_key = ?
      LIMIT 1
    `).get(idempotencyKey) as { job_id: string } | undefined

    return row?.job_id ?? null
  }

  saveMapping(idempotencyKey: string, jobId: string): void {
    const db = getDatabase()
    db.prepare(`
      INSERT INTO agent_job_idempotency (idempotency_key, job_id, created_at)
      VALUES (?, ?, ?)
      ON CONFLICT(idempotency_key) DO UPDATE SET
        job_id = excluded.job_id,
        created_at = excluded.created_at
    `).run(idempotencyKey, jobId, Date.now())
  }
}
