import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { Type } from '@earendil-works/pi-ai'
import type { AgentTool, AgentToolResult } from '@earendil-works/pi-agent-core'
import { getSandboxContainerService } from '../../runtime'
import { diffArtifacts, scanArtifactCandidateRoots, type FileSnapshot } from './artifactScan'
import { isPathWithinRoots, normalizePath } from './pathUtils'

const MAX_OUTPUT_CHARS = 8000
const SOFT_TIMEOUT_MS = 30_000
const HARD_TIMEOUT_MS = 10 * 60_000
const COMPLETED_PROCESS_TTL_MS = 5 * 60_000
type ShellProcessStatus = 'running' | 'terminating' | 'completed' | 'terminated' | 'failed'

type ShellProcessRecord = {
  id: string
  command: string
  child?: ChildProcessWithoutNullStreams
  cwd: string
  envProfile?: 'sandbox'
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
  const guidance = buildShellGuidance(record, failed, timedOut)
  return {
    command: record.command,
    processId: record.id,
    pid: record.child?.pid,
    envProfile: record.envProfile,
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
        ? diffArtifacts(record.beforeArtifacts, scanArtifactCandidateRoots(record.cwd, roots), record.toolCallId, 'shell')
      : [],
    guidance,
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

function looksLikePythonPackageError(text: string): boolean {
  return /\b(?:ModuleNotFoundError|No module named|DistributionNotFound|PackageNotFoundError|ImportError)\b/i.test(text)
}

function looksLikeNativeDependencyError(text: string): boolean {
  return /\b(?:OSError|dlopen|cannot load library|Library not loaded|image not found|libgobject|pango|cairo|fontconfig|girepository)\b/i.test(text)
}

function isSkillPath(value: string): boolean {
  return /(?:^|[/\\])\.doiy[/\\]skills[/\\][^;&|]+/i.test(value)
}

function invokesPython(command: string): boolean {
  return /(?:^|[\s;&|()])(?:python|python3)(?:\.\d+)?(?:\s|$)/.test(command)
}

function shouldAutoUseSandbox(command: string, cwd: string): boolean {
  if (!invokesPython(command)) return false
  return isSkillPath(cwd) || isSkillPath(command)
}

function buildShellGuidance(record: ShellProcessRecord, failed: boolean, timedOut: boolean): string | undefined {
  if (record.status === 'running' || record.status === 'terminating') {
    return 'Process is still running. Call shell with action="observe" and this processId to inspect output, or action="terminate" to stop it.'
  }
  if (!failed || !record.envProfile) return undefined
  const output = `${record.stderr}\n${record.stdout}`
  if (record.envProfile === 'sandbox' && looksLikePythonPackageError(output)) {
    return 'A package dependency appears to be missing in the sandbox container. Install the missing package with shell envProfile="sandbox" using the runtime package manager, such as python -m pip install ..., then rerun the command. Do not install into the host system.'
  }
  if (record.envProfile === 'sandbox' && looksLikeNativeDependencyError(output)) {
    return 'A native dependency appears to be missing from the sandbox container image. Do not install native libraries into the host system. Update the sandbox Docker image for the Skill requirement, rebuild it, then rerun with envProfile="sandbox".'
  }
  if (timedOut) return 'The command reached the soft timeout. Use shell action="observe" with this processId before starting another copy.'
  return undefined
}

export function createShellTool(roots: string[]): AgentTool {
  return {
    name: 'shell',
    label: '执行命令',
    description: 'Execute a shell command in an approved workspace directory for project work, local scripts, Skill scripts, git operations, conversions, or system inspection. Use file_write/file_edit for writing text file content instead of shell heredocs. Use envProfile="sandbox" for Skill scripts and dependency installs that should run inside the managed container rather than the host system. Python commands that run from or reference .doiy/skills are automatically routed to the sandbox if envProfile is omitted. Commands have a 30-second soft timeout: if still running, the tool returns partial stdout/stderr and a processId; call action="observe" with that processId to inspect progress, or action="terminate" to stop it. Newly generated files such as PDFs, images and spreadsheets are returned as artifacts for preview.',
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
        Type.Literal('sandbox'),
      ], { description: 'Optional runtime environment profile. Use "sandbox" to run commands inside the managed container.' })),
    }),
    execute: async (toolCallId, rawParams, signal?): Promise<AgentToolResult<any>> => {
      const params = rawParams as { action?: string; command?: string; cwd?: string; envProfile?: string; processId?: string }
      const action = params.action ?? 'run'

      if (action === 'observe' || action === 'terminate') {
        if (!params.processId) throw new Error('processId is required for shell observe/terminate.')
        const record = getShellProcess(params.processId)
        if (!record) throw new Error(`Shell process not found: ${params.processId}`)
        if (action === 'terminate' && record.status === 'running' && record.child) {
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
      if (params.envProfile && params.envProfile !== 'sandbox') {
        throw new Error(`Unsupported shell envProfile: ${params.envProfile}`)
      }
      const useSandbox = params.envProfile === 'sandbox' || shouldAutoUseSandbox(command, workDir)
      const sandboxRuntime = useSandbox
        ? getSandboxContainerService()
        : null
      const beforeArtifacts = scanArtifactCandidateRoots(workDir, roots)

      return new Promise((resolve) => {
        let settled = false
        const processId = `shell:${randomUUID()}`
        const record: ShellProcessRecord = {
          id: processId,
          command,
          child: undefined,
          cwd: workDir,
          envProfile: useSandbox ? 'sandbox' : undefined,
          beforeArtifacts,
          exitCode: null,
          hardTimeout: setTimeout(() => {
            if (record.status !== 'running' && record.status !== 'terminating') return
            record.child?.kill('SIGTERM')
            updateRecordStatus(record, 'terminating', record.exitCode, 'SIGTERM')
          }, HARD_TIMEOUT_MS),
          signalCode: null,
          status: 'running',
          stderr: '',
          stdout: '',
          toolCallId,
        }
        runningShellProcesses.set(processId, record)

        const softTimeout = setTimeout(() => {
          if (settled || record.status !== 'running') return
          settled = true
          const result = buildShellResult(record, roots, true)
          resolve({ content: [{ type: 'text', text: JSON.stringify(result) }], details: result })
        }, SOFT_TIMEOUT_MS)

        function resolveWithRecord(timedOut = false): void {
          if (settled) return
          settled = true
          cacheCompletedRecord(record)
          const result = buildShellResult(record, roots, timedOut)
          resolve({ content: [{ type: 'text', text: JSON.stringify(result) }], details: result })
        }

        function attachChildHandlers(child: ChildProcessWithoutNullStreams): void {
          record.child = child
          child.stdout.on('data', (chunk: Buffer) => {
            record.stdout = appendOutput(record.stdout, chunk)
          })
          child.stderr.on('data', (chunk: Buffer) => {
            record.stderr = appendOutput(record.stderr, chunk)
          })
          child.on('error', (error) => {
            record.stderr = appendOutput(record.stderr, Buffer.from(error.message))
            finishRecord(record, 'failed', 1, null)
            if (!settled) resolveWithRecord()
            else cacheCompletedRecord(record)
          })
          child.on('close', (exitCode, signalCode) => {
            clearTimeout(softTimeout)
            finishRecord(record, record.status === 'terminating' ? 'terminated' : 'completed', exitCode, signalCode)
            if (!settled) resolveWithRecord()
            else cacheCompletedRecord(record)
          })
        }

        if (sandboxRuntime) {
          void sandboxRuntime.spawnShell(command, workDir, roots).then((child) => {
            attachChildHandlers(child)
          }).catch((error) => {
            clearTimeout(softTimeout)
            record.stderr = appendOutput(record.stderr, Buffer.from(error instanceof Error ? error.message : String(error)))
            finishRecord(record, 'failed', 1, null)
            resolveWithRecord()
          })
        } else {
          const shell = process.platform === 'win32' ? 'cmd' : '/bin/sh'
          const shellArgs = process.platform === 'win32' ? ['/c', command] : ['-c', command]
          attachChildHandlers(spawn(shell, shellArgs, {
            cwd: workDir,
            env: { ...process.env, LANG: 'en_US.UTF-8' },
          }))
        }

        if (signal) {
          signal.addEventListener('abort', () => {
            clearTimeout(softTimeout)
            if (record.status === 'running') {
              record.child?.kill('SIGTERM')
              updateRecordStatus(record, 'terminating', record.exitCode, 'SIGTERM')
            }
          }, { once: true })
        }
      })
    },
  }
}
