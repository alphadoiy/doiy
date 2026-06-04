import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { Type } from '@earendil-works/pi-ai'
import type { AgentTool, AgentToolResult } from '@earendil-works/pi-agent-core'
import type { ArtifactRef } from '@/shared/ipc'
import { getArtifactKind, toArtifactRef } from '../../artifacts'
import { getPythonSandboxService } from '../../runtime'
import { isPathWithinRoots, normalizePath } from './pathUtils'

const MAX_OUTPUT_CHARS = 8000
const SOFT_TIMEOUT_MS = 30_000
const HARD_TIMEOUT_MS = 10 * 60_000
const COMPLETED_PROCESS_TTL_MS = 5 * 60_000
const MAX_SCAN_FILES = 1000
const MAX_SCAN_DEPTH = 4
const MAX_ARTIFACTS = 12
const ARTIFACT_EXTENSIONS = new Set([
  '.pdf',
  '.md',
  '.markdown',
  '.html',
  '.htm',
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.webp',
  '.svg',
  '.xlsx',
  '.xls',
  '.csv',
  '.tsv',
  '.txt',
  '.json',
  '.zip',
  '.gz',
  '.tgz',
])
const IGNORED_DIRS = new Set(['.git', 'node_modules', 'dist', 'build', '.vite'])

type FileSnapshot = {
  mtimeMs: number
  size: number
}

type ShellProcessStatus = 'running' | 'terminating' | 'completed' | 'terminated' | 'failed'

type ShellProcessRecord = {
  id: string
  command: string
  child: ChildProcessWithoutNullStreams
  cwd: string
  beforeArtifacts: Map<string, FileSnapshot>
  exitCode: number | null
  hardTimeout: NodeJS.Timeout
  signalCode: NodeJS.Signals | null
  status: ShellProcessStatus
  stderr: string
  stdout: string
  toolCallId: string
}

const runningShellProcesses = new Map<string, ShellProcessRecord>()
const completedShellProcesses = new Map<string, ShellProcessRecord>()

function appendOutput(current: string, chunk: Buffer): string {
  return `${current}${chunk.toString('utf8')}`.slice(-MAX_OUTPUT_CHARS)
}

function buildShellResult(record: ShellProcessRecord, roots: string[], timedOut = false): Record<string, unknown> {
  const completed = record.status !== 'running' && record.status !== 'terminating'
  const failed = completed && (record.status === 'failed' || record.status === 'terminated' || (record.exitCode ?? 0) !== 0)
  return {
    command: record.command,
    processId: record.id,
    pid: record.child.pid,
    status: record.status,
    ok: completed ? !failed : undefined,
    failed,
    timedOut,
    exitCode: record.exitCode,
    signal: record.signalCode,
    stdout: record.stdout,
    stderr: record.stderr,
    errorSummary: failed
      ? [
          record.status === 'failed' ? 'process failed to start or crashed' : null,
          record.status === 'terminated' ? `process terminated${record.signalCode ? ` by ${record.signalCode}` : ''}` : null,
          (record.exitCode ?? 0) !== 0 ? `exit code ${record.exitCode}` : null,
          record.stderr.trim() ? record.stderr.trim().split(/\r?\n/).slice(-4).join('\n') : null,
        ].filter(Boolean).join('\n')
      : undefined,
    artifacts: completed
      ? diffArtifacts(record.beforeArtifacts, scanArtifactCandidateRoots(record.cwd, roots), record.toolCallId)
      : [],
    guidance: record.status === 'running' || record.status === 'terminating'
      ? 'Process is still running. Call shell with action="observe" and this processId to inspect output, or action="terminate" to stop it.'
      : undefined,
  }
}

function updateRecordStatus(record: ShellProcessRecord, status: ShellProcessStatus, exitCode: number | null, signalCode: NodeJS.Signals | null): void {
  record.status = status
  record.exitCode = exitCode
  record.signalCode = signalCode
}

function finishRecord(record: ShellProcessRecord, status: Exclude<ShellProcessStatus, 'running' | 'terminating'>, exitCode: number | null, signalCode: NodeJS.Signals | null): void {
  updateRecordStatus(record, status, exitCode, signalCode)
  clearTimeout(record.hardTimeout)
}

function cacheCompletedRecord(record: ShellProcessRecord): void {
  runningShellProcesses.delete(record.id)
  completedShellProcesses.set(record.id, record)
  const cleanup = setTimeout(() => {
    completedShellProcesses.delete(record.id)
  }, COMPLETED_PROCESS_TTL_MS)
  cleanup.unref?.()
}

function getShellProcess(processId: string): ShellProcessRecord | undefined {
  return runningShellProcesses.get(processId) ?? completedShellProcesses.get(processId)
}

function shouldTrackArtifact(filePath: string): boolean {
  const ext = path.extname(filePath).toLowerCase()
  if (!ARTIFACT_EXTENSIONS.has(ext)) return false
  return getArtifactKind(filePath) !== 'other'
}

function scanArtifactCandidates(root: string, roots: string[]): Map<string, FileSnapshot> {
  const result = new Map<string, FileSnapshot>()

  function visit(dir: string, depth: number): void {
    if (result.size >= MAX_SCAN_FILES || depth > MAX_SCAN_DEPTH) return
    let entries: fs.Dirent[]
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }

    for (const entry of entries) {
      if (result.size >= MAX_SCAN_FILES) return
      const fullPath = path.join(dir, entry.name)
      if (entry.isDirectory()) {
        if (!IGNORED_DIRS.has(entry.name)) visit(fullPath, depth + 1)
        continue
      }
      if (!entry.isFile() || !shouldTrackArtifact(fullPath) || !isPathWithinRoots(fullPath, roots)) continue
      try {
        const stat = fs.statSync(fullPath)
        result.set(fullPath, { mtimeMs: stat.mtimeMs, size: stat.size })
      } catch {
        // Ignore files that disappeared during the scan.
      }
    }
  }

  visit(root, 0)
  return result
}

function scanArtifactCandidateRoots(workDir: string, roots: string[]): Map<string, FileSnapshot> {
  const scanRoots = [workDir]
  const primaryRoot = roots[0]
  if (primaryRoot) scanRoots.push(path.join(primaryRoot, '.doiy', 'runtime', 'artifacts', 'skills'))

  const merged = new Map<string, FileSnapshot>()
  for (const root of scanRoots.map((item) => path.resolve(item)).filter((item, index, all) => all.indexOf(item) === index)) {
    for (const [filePath, snapshot] of scanArtifactCandidates(root, roots)) {
      merged.set(filePath, snapshot)
    }
  }
  return merged
}

function diffArtifacts(before: Map<string, FileSnapshot>, after: Map<string, FileSnapshot>, toolCallId: string): ArtifactRef[] {
  const artifacts: ArtifactRef[] = []
  for (const [filePath, snapshot] of after) {
    const previous = before.get(filePath)
    if (previous && previous.mtimeMs === snapshot.mtimeMs && previous.size === snapshot.size) continue
    try {
      artifacts.push(toArtifactRef(filePath, { sourceToolCallId: toolCallId, sourceToolName: 'shell' }))
    } catch {
      // Ignore candidates that cannot be stat'ed or classified.
    }
  }
  return artifacts
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, MAX_ARTIFACTS)
}

export function createShellTool(roots: string[]): AgentTool {
  return {
    name: 'shell',
    label: '执行命令',
    description: 'Execute a shell command in an approved workspace directory for project work, local scripts, Skill scripts, git operations, or system inspection. Commands have a 30-second soft timeout: if still running, the tool returns partial stdout/stderr and a processId; call action="observe" with that processId to inspect progress, or action="terminate" to stop it. Newly generated files such as PDFs, Markdown, HTML, images and spreadsheets are returned as artifacts for preview.',
    parameters: Type.Object({
      action: Type.Optional(Type.Union([
        Type.Literal('run'),
        Type.Literal('observe'),
        Type.Literal('terminate'),
      ], { description: 'Defaults to "run". Use "observe" to inspect a soft-timed-out process, or "terminate" to stop it.' })),
      command: Type.Optional(Type.String({ description: 'Shell command to execute when action is "run".' })),
      cwd: Type.Optional(Type.String({ description: 'Working directory (defaults to workspace root).' })),
      processId: Type.Optional(Type.String({ description: 'Process id returned by a previous soft-timed-out shell command.' })),
      envProfile: Type.Optional(Type.Union([
        Type.Literal('python-sandbox'),
      ], { description: 'Optional runtime environment profile. Use "python-sandbox" when running Python scripts that need the managed Python sandbox packages or capability pack native paths.' })),
    }),
    execute: async (toolCallId, rawParams, signal?): Promise<AgentToolResult<any>> => {
      const params = rawParams as { action?: string; command?: string; cwd?: string; envProfile?: string; processId?: string }
      const action = params.action ?? 'run'

      if (action === 'observe' || action === 'terminate') {
        if (!params.processId) throw new Error('processId is required for shell observe/terminate.')
        const record = getShellProcess(params.processId)
        if (!record) throw new Error(`Shell process not found: ${params.processId}`)
        if (action === 'terminate' && record.status === 'running') {
          record.child.kill('SIGTERM')
          updateRecordStatus(record, 'terminating', record.exitCode, 'SIGTERM')
        }
        const result = buildShellResult(record, roots)
        return { content: [{ type: 'text', text: JSON.stringify(result) }], details: result }
      }

      const command = params.command?.trim()
      if (!command) throw new Error('command is required for shell run.')
      const workDir = params.cwd ? normalizePath(params.cwd) : roots[0] || process.cwd()
      if (!isPathWithinRoots(workDir, roots)) throw new Error('Shell cwd is outside approved workspace roots.')
      if (params.envProfile && params.envProfile !== 'python-sandbox') {
        throw new Error(`Unsupported shell envProfile: ${params.envProfile}`)
      }
      const runtimeEnv = params.envProfile === 'python-sandbox'
        ? await getPythonSandboxService().executionEnvironment()
        : {}
      const beforeArtifacts = scanArtifactCandidateRoots(workDir, roots)

      return new Promise((resolve) => {
        const shell = process.platform === 'win32' ? 'cmd' : '/bin/sh'
        const shellArgs = process.platform === 'win32' ? ['/c', command] : ['-c', command]

        let settled = false
        const child = spawn(shell, shellArgs, {
          cwd: workDir,
          env: { ...process.env, ...runtimeEnv, LANG: 'en_US.UTF-8' },
        })
        const processId = `shell:${randomUUID()}`
        const record: ShellProcessRecord = {
          id: processId,
          command,
          child,
          cwd: workDir,
          beforeArtifacts,
          exitCode: null,
          hardTimeout: setTimeout(() => {
            if (record.status !== 'running' && record.status !== 'terminating') return
            record.child.kill('SIGTERM')
            updateRecordStatus(record, 'terminating', record.exitCode, 'SIGTERM')
          }, HARD_TIMEOUT_MS),
          signalCode: null,
          status: 'running',
          stderr: '',
          stdout: '',
          toolCallId,
        }
        runningShellProcesses.set(processId, record)

        child.stdout.on('data', (chunk: Buffer) => {
          record.stdout = appendOutput(record.stdout, chunk)
        })
        child.stderr.on('data', (chunk: Buffer) => {
          record.stderr = appendOutput(record.stderr, chunk)
        })
        child.on('error', (error) => {
          record.stderr = appendOutput(record.stderr, Buffer.from(error.message))
          finishRecord(record, 'failed', 1, null)
          if (!settled) {
            settled = true
            cacheCompletedRecord(record)
            const result = buildShellResult(record, roots)
            resolve({ content: [{ type: 'text', text: JSON.stringify(result) }], details: result })
          } else {
            cacheCompletedRecord(record)
          }
        })
        child.on('close', (exitCode, signalCode) => {
          clearTimeout(softTimeout)
          finishRecord(record, record.status === 'terminating' ? 'terminated' : 'completed', exitCode, signalCode)
          if (!settled) {
            settled = true
            cacheCompletedRecord(record)
            const result = buildShellResult(record, roots)
            resolve({ content: [{ type: 'text', text: JSON.stringify(result) }], details: result })
          } else {
            cacheCompletedRecord(record)
          }
        })

        const softTimeout = setTimeout(() => {
          if (settled || record.status !== 'running') return
          settled = true
          const result = buildShellResult(record, roots, true)
          resolve({ content: [{ type: 'text', text: JSON.stringify(result) }], details: result })
        }, SOFT_TIMEOUT_MS)

        if (signal) {
          signal.addEventListener('abort', () => {
            clearTimeout(softTimeout)
            if (record.status === 'running') {
              record.child.kill('SIGTERM')
              updateRecordStatus(record, 'terminating', record.exitCode, 'SIGTERM')
            }
          }, { once: true })
        }
      })
    },
  }
}
