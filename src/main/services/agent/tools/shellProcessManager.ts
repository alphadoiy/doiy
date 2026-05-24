import { spawn, type ChildProcess } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import path from 'node:path'
import { isPathWithinRoots } from './pathUtils'

const MAX_OUTPUT_CHARS = 8000
const MAX_STORED_OUTPUT_CHARS = 64_000
const MAX_BACKGROUND_PROCESSES = 4
const DEFAULT_TIMEOUT_MS = 30_000
const MAX_TIMEOUT_MS = 10 * 60_000
const MIN_TIMEOUT_MS = 1000
const COMPLETED_PROCESS_RETENTION_MS = 5 * 60_000
const FOREGROUND_KILL_GRACE_MS = 1500

export interface ShellRunParams {
  command: string
  cwd?: string
  runInBackground?: boolean
  timeoutMs?: number
  env?: Record<string, string>
}

export interface ShellRunResult {
  command: string
  cwd: string
  exitCode?: number | null
  signal?: NodeJS.Signals | null
  shellId?: string
  stdout: string
  stderr: string
  success: boolean
  timedOut?: boolean
  running?: boolean
  error?: string
}

export interface ShellOutputResult {
  shellId: string
  stdout: string
  stderr: string
  output: string
  running: boolean
  success: boolean
  exitCode?: number | null
  signal?: NodeJS.Signals | null
  command?: string
  cwd?: string
  startedAt?: number
  finishedAt?: number
  error?: string
}

export interface ShellKillResult {
  shellId: string
  success: boolean
  error?: string
}

interface ManagedShellProcess {
  command: string
  cwd: string
  error?: string
  exitCode?: number | null
  finishedAt?: number
  process: ChildProcess
  signal?: NodeJS.Signals | null
  startedAt: number
  stdout: string
  stderr: string
  lastReadStdout: number
  lastReadStderr: number
  lifetimeTimer?: NodeJS.Timeout
}

function truncate(value: string, max = MAX_OUTPUT_CHARS): string {
  return value.length > max ? value.slice(0, max) : value
}

function appendTextBounded(value: string, chunk: string, max = MAX_STORED_OUTPUT_CHARS): string {
  const next = value + chunk
  return next.length > max ? next.slice(next.length - max) : next
}

function appendBounded(
  managed: ManagedShellProcess,
  stream: 'stdout' | 'stderr',
  chunk: string,
): void {
  managed[stream] += chunk
  const overflow = managed[stream].length - MAX_STORED_OUTPUT_CHARS
  if (overflow <= 0) return
  managed[stream] = managed[stream].slice(overflow)
  if (stream === 'stdout') {
    managed.lastReadStdout = Math.max(0, managed.lastReadStdout - overflow)
  } else {
    managed.lastReadStderr = Math.max(0, managed.lastReadStderr - overflow)
  }
}

function clampTimeout(timeoutMs?: number): number {
  if (!Number.isFinite(timeoutMs)) return DEFAULT_TIMEOUT_MS
  return Math.min(Math.max(Math.floor(timeoutMs ?? DEFAULT_TIMEOUT_MS), MIN_TIMEOUT_MS), MAX_TIMEOUT_MS)
}

function resolveCwd(cwd: string | undefined, roots: string[]): string {
  const fallback = roots[0] || process.cwd()
  const resolved = cwd ? path.resolve(cwd) : fallback
  if (roots.length > 0 && !isPathWithinRoots(resolved, roots)) {
    throw new Error(`Working directory is outside approved workspace roots: ${resolved}`)
  }
  return resolved
}

function resolveShell(command: string): { file: string; args: string[] } {
  if (process.platform === 'win32') return { file: 'cmd', args: ['/c', command] }
  return { file: '/bin/sh', args: ['-c', command] }
}

function killProcessTree(child: ChildProcess): void {
  if (!child.pid || child.killed) return
  if (process.platform === 'win32') {
    spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], { shell: false, stdio: 'ignore' }).unref()
    return
  }
  try {
    process.kill(-child.pid, 'SIGTERM')
  } catch {
    child.kill('SIGTERM')
  }
}

export class ShellProcessManager {
  private readonly processes = new Map<string, ManagedShellProcess>()

  constructor(private readonly roots: string[]) {}

  async run(params: ShellRunParams, signal?: AbortSignal): Promise<ShellRunResult> {
    const command = params.command.trim()
    if (!command) {
      return {
        command: params.command,
        cwd: params.cwd || this.roots[0] || process.cwd(),
        stderr: 'command is required',
        stdout: '',
        success: false,
      }
    }

    const cwd = resolveCwd(params.cwd, this.roots)
    const timeoutMs = clampTimeout(params.timeoutMs)
    const shell = resolveShell(command)
    const env = params.env ? { ...process.env, ...params.env, LANG: 'en_US.UTF-8' } : { ...process.env, LANG: 'en_US.UTF-8' }

    if (params.runInBackground) {
      this.cleanupCompletedProcesses()
      if (this.runningProcessCount() >= MAX_BACKGROUND_PROCESSES) {
        return {
          command,
          cwd,
          error: `Too many background shell commands are running. Limit is ${MAX_BACKGROUND_PROCESSES}.`,
          stderr: '',
          stdout: '',
          success: false,
        }
      }
      const child = spawn(shell.file, shell.args, {
        cwd,
        detached: process.platform !== 'win32',
        env,
        shell: false,
      })
      const shellId = randomUUID()
      const managed: ManagedShellProcess = {
        command,
        cwd,
        exitCode: null,
        lastReadStderr: 0,
        lastReadStdout: 0,
        process: child,
        signal: null,
        startedAt: Date.now(),
        stderr: '',
        stdout: '',
      }
      managed.lifetimeTimer = setTimeout(() => {
        if (managed.finishedAt !== undefined) return
        managed.error = `Command timed out after ${MAX_TIMEOUT_MS}ms`
        appendBounded(managed, 'stderr', managed.error)
        killProcessTree(child)
      }, MAX_TIMEOUT_MS)
      managed.lifetimeTimer.unref?.()
      child.stdout?.on('data', (chunk) => appendBounded(managed, 'stdout', String(chunk)))
      child.stderr?.on('data', (chunk) => appendBounded(managed, 'stderr', String(chunk)))
      child.on('error', (error) => {
        managed.error = error.message
        appendBounded(managed, 'stderr', error.message)
      })
      child.on('close', (code, closeSignal) => {
        if (managed.lifetimeTimer) clearTimeout(managed.lifetimeTimer)
        managed.exitCode = code
        managed.signal = closeSignal
        managed.finishedAt = Date.now()
        if (code !== 0 && !managed.error) {
          managed.error = code === null
            ? `Command exited with signal ${closeSignal ?? 'unknown'}`
            : `Command exited with code ${code}`
        }
        const cleanupTimer = setTimeout(() => {
          this.processes.delete(shellId)
        }, COMPLETED_PROCESS_RETENTION_MS)
        cleanupTimer.unref?.()
      })
      this.processes.set(shellId, managed)
      signal?.addEventListener('abort', () => {
        this.kill(shellId)
      }, { once: true })
      return {
        command,
        cwd,
        exitCode: null,
        running: true,
        signal: null,
        shellId,
        stderr: '',
        stdout: '',
        success: true,
      }
    }

    return await new Promise<ShellRunResult>((resolve) => {
      const child = spawn(shell.file, shell.args, {
        cwd,
        detached: process.platform !== 'win32',
        env,
        shell: false,
      })
      let stdout = ''
      let stderr = ''
      let settled = false
      let timedOut = false
      let signalCode: NodeJS.Signals | null = null
      let forceSettleTimer: NodeJS.Timeout | undefined

      const settle = (result: ShellRunResult) => {
        if (settled) return
        settled = true
        clearTimeout(timeout)
        if (forceSettleTimer) clearTimeout(forceSettleTimer)
        resolve(result)
      }

      const settleAfterKill = (error: string) => {
        killProcessTree(child)
        forceSettleTimer = setTimeout(() => {
          settle({
            command,
            cwd,
            error,
            exitCode: child.exitCode,
            signal: child.signalCode,
            stderr: truncate(stderr),
            stdout: truncate(stdout),
            success: false,
            timedOut,
          })
        }, FOREGROUND_KILL_GRACE_MS)
      }

      const timeout = setTimeout(() => {
        timedOut = true
        settleAfterKill(`Command timed out after ${timeoutMs}ms`)
      }, timeoutMs)

      const abort = () => {
        settleAfterKill('Command aborted')
      }
      signal?.addEventListener('abort', abort, { once: true })

      child.stdout?.on('data', (chunk) => {
        stdout = appendTextBounded(stdout, String(chunk))
      })
      child.stderr?.on('data', (chunk) => {
        stderr = appendTextBounded(stderr, String(chunk))
      })
      child.on('error', (error) => {
        signal?.removeEventListener('abort', abort)
        settle({
          command,
          cwd,
          error: error.message,
          exitCode: child.exitCode,
          signal: child.signalCode,
          stderr: truncate(stderr),
          stdout: truncate(stdout),
          success: false,
        })
      })
      child.on('exit', (_code, exitSignal) => {
        signalCode = exitSignal
      })
      child.on('close', (code, closeSignal) => {
        signal?.removeEventListener('abort', abort)
        const resolvedSignal = signalCode ?? closeSignal ?? child.signalCode
        const error = timedOut
          ? `Command timed out after ${timeoutMs}ms`
          : code === 0 ? undefined : code === null
            ? `Command exited with signal ${resolvedSignal ?? 'unknown'}`
            : `Command exited with code ${code}`
        settle({
          command,
          cwd,
          error,
          exitCode: code,
          signal: resolvedSignal,
          stderr: truncate(stderr),
          stdout: truncate(stdout),
          success: !timedOut && code === 0,
          timedOut,
        })
      })
    })
  }

  getOutput(shellId: string, filter?: string): ShellOutputResult {
    const managed = this.processes.get(shellId)
    if (!managed) {
      return {
        error: `Shell ID not found: ${shellId}`,
        output: '',
        running: false,
        shellId,
        stderr: '',
        stdout: '',
        success: false,
      }
    }

    const stdout = managed.stdout.slice(managed.lastReadStdout)
    const stderr = managed.stderr.slice(managed.lastReadStderr)
    managed.lastReadStdout = managed.stdout.length
    managed.lastReadStderr = managed.stderr.length

    let output = stdout + stderr
    if (filter?.trim()) {
      try {
        const regex = new RegExp(filter, 'm')
        output = output.split('\n').filter((line) => regex.test(line)).join('\n')
      } catch {
        // Ignore invalid filters and return unfiltered output.
      }
    }

    const exitCode = managed.exitCode ?? managed.process.exitCode
    const running = !managed.error && managed.finishedAt === undefined && managed.process.exitCode === null && managed.process.signalCode === null

    return {
      command: managed.command,
      cwd: managed.cwd,
      error: managed.error,
      exitCode,
      finishedAt: managed.finishedAt,
      output: truncate(output),
      running,
      signal: managed.signal ?? managed.process.signalCode,
      shellId,
      startedAt: managed.startedAt,
      stderr: truncate(stderr),
      stdout: truncate(stdout),
      success: !managed.error && (running || exitCode === 0),
    }
  }

  kill(shellId: string): ShellKillResult {
    const managed = this.processes.get(shellId)
    if (!managed) {
      return { error: `Shell ID not found: ${shellId}`, shellId, success: false }
    }
    if (managed.finishedAt !== undefined) {
      return { error: 'Command already finished.', shellId, success: false }
    }
    try {
      killProcessTree(managed.process)
      managed.error = 'Command killed by user request'
      return { shellId, success: true }
    } catch (error) {
      return {
        error: error instanceof Error ? error.message : String(error),
        shellId,
        success: false,
      }
    }
  }

  private cleanupCompletedProcesses(): void {
    const cutoff = Date.now() - COMPLETED_PROCESS_RETENTION_MS
    for (const [shellId, managed] of this.processes) {
      if (managed.finishedAt !== undefined && managed.finishedAt < cutoff) {
        this.processes.delete(shellId)
      }
    }
  }

  private runningProcessCount(): number {
    let count = 0
    for (const managed of this.processes.values()) {
      if (managed.finishedAt === undefined && managed.process.exitCode === null && managed.process.signalCode === null) {
        count += 1
      }
    }
    return count
  }

  isIdle(): boolean {
    this.cleanupCompletedProcesses()
    return this.processes.size === 0
  }
}
