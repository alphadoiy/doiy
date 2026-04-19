/**
 * WorkerManager — main process singleton that manages utilityProcess workers.
 *
 * Handles lifecycle (fork, restart, shutdown) and message routing for
 * agent and ingest workers.
 */

import path from 'node:path'
import fs from 'node:fs'
import { utilityProcess } from 'electron'
import type { UtilityProcess, App } from 'electron'
import { bridgeDbRequests } from '../services/database/DatabaseBridge'
import { loadProviderToken } from '../services/preferences/PreferenceService'
import type {
  AgentWorkerRequest,
  AgentWorkerResponse,
  IngestWorkerRequest,
  IngestWorkerResponse,
} from '@/shared/worker-protocol'
import { getLogger } from '../services/logging/LoggerService'

const logger = getLogger('workers')

type WorkerState = {
  process: UtilityProcess
  ready: boolean
  onReady: Array<() => void>
}

let agentWorker: WorkerState | null = null
let ingestWorker: WorkerState | null = null
let appRef: App | null = null
let isStopping = false
const SUPPRESSED_EXIT_CODES = new Set([2, 15])

// SIGINT/SIGTERM from Ctrl+C arrive to the whole process group simultaneously.
// Workers die from the signal and their exit events may fire before the main
// SIGINT handler in index.ts calls markWorkersStopping(). Setting the flag
// here as early as possible eliminates that race.
process.on('SIGINT', () => { isStopping = true })
process.on('SIGTERM', () => { isStopping = true })

function shouldLogWorkerExit(code: number): boolean {
  if (isStopping) return false
  // UtilityProcess exits with the signal number (SIGINT=2, SIGTERM=15).
  return !SUPPRESSED_EXIT_CODES.has(code)
}

function getDbPath(app: App): string {
  return path.join(app.getPath('userData'), 'doiy.db')
}

function resolveWorkerScriptPath(fileName: string): string {
  const candidates = [
    path.join(__dirname, 'workers', fileName),
    path.join(__dirname, fileName),
  ]

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate
  }

  return candidates[0]
}

function forkWorker(
  scriptPath: string,
  app: App,
  onMessage: (msg: unknown) => void,
  label: string,
): WorkerState {
  const child = utilityProcess.fork(scriptPath, [], {
    serviceName: label,
  })

  const state: WorkerState = {
    process: child,
    ready: false,
    onReady: [],
  }

  child.on('message', (msg: unknown) => {
    if (msg && typeof msg === 'object' && (msg as Record<string, unknown>).type === 'ready') {
      state.ready = true
      for (const cb of state.onReady) cb()
      state.onReady.length = 0
      logger.info({ label }, 'worker ready')
      return
    }
    onMessage(msg)
  })

  child.on('exit', (code) => {
    setImmediate(() => {
      if (!shouldLogWorkerExit(code)) return
      logger.warn({ label, exitCode: code }, 'worker exited')
    })
  })

  bridgeDbRequests(child)

  return state
}

function waitForReady(state: WorkerState): Promise<void> {
  if (state.ready) return Promise.resolve()
  return new Promise((resolve) => state.onReady.push(resolve))
}

// ── Agent Worker ───────────────────────────────────────────────────────────────

type AgentWorkerListener = (msg: AgentWorkerResponse) => void
const agentListeners: AgentWorkerListener[] = []

export function onAgentWorkerMessage(listener: AgentWorkerListener): () => void {
  agentListeners.push(listener)
  return () => {
    const idx = agentListeners.indexOf(listener)
    if (idx >= 0) agentListeners.splice(idx, 1)
  }
}

export async function sendToAgentWorker(request: AgentWorkerRequest): Promise<void> {
  if (!agentWorker || !appRef) {
    throw new Error('Agent worker not initialized')
  }
  await waitForReady(agentWorker)
  agentWorker.process.postMessage(request)
}

// ── Ingest Worker ──────────────────────────────────────────────────────────────

type IngestWorkerListener = (msg: IngestWorkerResponse) => void
const ingestListeners: IngestWorkerListener[] = []

export function onIngestWorkerMessage(listener: IngestWorkerListener): () => void {
  ingestListeners.push(listener)
  return () => {
    const idx = ingestListeners.indexOf(listener)
    if (idx >= 0) ingestListeners.splice(idx, 1)
  }
}

export async function sendToIngestWorker(request: IngestWorkerRequest): Promise<void> {
  if (!ingestWorker || !appRef) {
    throw new Error('Ingest worker not initialized')
  }
  await waitForReady(ingestWorker)
  ingestWorker.process.postMessage(request)
}

// ── Lifecycle ──────────────────────────────────────────────────────────────────

export function initWorkers(app: App): void {
  isStopping = false
  appRef = app
  const dbPath = getDbPath(app)
  const userDataPath = app.getPath('userData')
  let providerToken: string | null = null
  try {
    providerToken = loadProviderToken(app)
  } catch {
    providerToken = null
  }

  const agentScript = resolveWorkerScriptPath('agent-worker.js')
  agentWorker = forkWorker(agentScript, app, (msg) => {
    for (const listener of agentListeners) {
      listener(msg as AgentWorkerResponse)
    }
  }, 'doiy-agent-worker')

  agentWorker.process.postMessage({
    type: 'init',
    dbPath,
    userDataPath,
    cwd: process.cwd(),
    providerToken,
  } satisfies AgentWorkerRequest)

  const ingestScript = resolveWorkerScriptPath('ingest-worker.js')
  ingestWorker = forkWorker(ingestScript, app, (msg) => {
    for (const listener of ingestListeners) {
      listener(msg as IngestWorkerResponse)
    }
  }, 'doiy-ingest-worker')

  ingestWorker.process.postMessage({
    type: 'init',
    dbPath,
    userDataPath,
  } satisfies IngestWorkerRequest)

  logger.info({}, 'workers initialized')
}

export function markWorkersStopping(): void {
  isStopping = true
}

export function stopWorkers(): void {
  markWorkersStopping()
  if (agentWorker) {
    agentWorker.process.kill()
    agentWorker = null
  }
  if (ingestWorker) {
    ingestWorker.process.kill()
    ingestWorker = null
  }
}
