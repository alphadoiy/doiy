import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import type { App } from 'electron'
import { AgentRunRepository } from './repository/AgentRunRepository'

export interface AgentRunContext {
  runId: string
  jobId: string
  taskType: string
  traceId: string
}

let wikiLogPath: string | null = null
const runRepository = new AgentRunRepository()

function ensureWikiPaths(app: App): string {
  const wikiDir = path.join(app.getPath('userData'), 'wiki')
  fs.mkdirSync(wikiDir, { recursive: true })
  wikiLogPath = path.join(wikiDir, 'log.md')
  if (!fs.existsSync(wikiLogPath)) {
    fs.writeFileSync(wikiLogPath, '# Doiy Agent Log\n\n', 'utf-8')
  }
  return wikiLogPath
}

export function initAgentRunLogger(app: App): void {
  ensureWikiPaths(app)
}

function getWikiLogPath(): string {
  if (!wikiLogPath) {
    throw new Error('AgentRunLogger not initialized')
  }
  return wikiLogPath
}

export function startRun(jobId: string, taskType: string, traceId: string): AgentRunContext {
  const runId = randomUUID()
  const now = Date.now()

  runRepository.start(runId, jobId, taskType, traceId, now)

  appendLogLine(runId, taskType, `run started (job=${jobId})`)

  return { runId, jobId, taskType, traceId }
}

export function finishRun(run: AgentRunContext, status: 'succeeded' | 'failed' | 'cancelled', error?: { code: string; message: string }): void {
  runRepository.finish(run.runId, status, Date.now(), error)

  const suffix = error ? ` (${error.code}: ${error.message})` : ''
  appendLogLine(run.runId, run.taskType, `run ${status}${suffix}`)
}

export function markRunningRunsInterrupted(): number {
  return runRepository.markRunningInterrupted(Date.now())
}

export function appendLogLine(runId: string, taskType: string, message: string): string {
  const timestamp = new Date().toISOString()
  const line = `- ${timestamp} [${taskType}] (${runId}) ${message}`
  fs.appendFileSync(getWikiLogPath(), `${line}\n`, 'utf-8')
  return line
}
