import { performance } from 'node:perf_hooks'
import type {
  RuntimeCapability,
  RuntimeDetectResult,
  RuntimeExecRequest,
  RuntimeExecResult,
  RuntimeHealthCheckResult,
  RuntimeProvider,
  RuntimeProvisionResult,
} from '../types'
import type { SandboxContainerService } from '../SandboxContainerService'

function shellQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`
}

function buildCommand(request: RuntimeExecRequest): string {
  const args = (request.args ?? []).map(shellQuote).join(' ')
  switch (request.mode) {
    case 'script':
      return `python -c ${shellQuote(request.content)}${args ? ` ${args}` : ''}`
    case 'module':
      return `python -m ${shellQuote(request.content)}${args ? ` ${args}` : ''}`
    case 'file':
      return `python ${shellQuote(request.content)}${args ? ` ${args}` : ''}`
    case 'command':
      return request.content
    default:
      return request.content
  }
}

export class PythonContainerRuntimeProvider implements RuntimeProvider {
  readonly id = 'python'
  readonly displayName = 'Sandbox Container'
  readonly capabilities: readonly RuntimeCapability[] = ['python.core', 'python.ml', 'python.ocr', 'python.science']

  constructor(private readonly sandbox: SandboxContainerService) {}

  async detect(): Promise<RuntimeDetectResult> {
    try {
      const snapshot = await this.sandbox.snapshot()
      return {
        available: snapshot.healthy,
        executablePath: snapshot.runtimeVersion,
        source: 'container',
        version: snapshot.runtimeVersion,
        error: snapshot.error,
      }
    } catch (error) {
      return {
        available: false,
        source: 'container',
        error: error instanceof Error ? error.message : String(error),
      }
    }
  }

  async provision(): Promise<RuntimeProvisionResult> {
    try {
      const snapshot = await this.sandbox.snapshot()
      if (!snapshot.healthy) {
        return { success: false, error: snapshot.error || 'Sandbox container is not healthy.' }
      }
      return { success: true, runtimePath: snapshot.runtimeVersion }
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : String(error) }
    }
  }

  async healthCheck(): Promise<RuntimeHealthCheckResult> {
    const started = performance.now()
    const result = await this.execute({
      mode: 'script',
      content: 'import trafilatura; print("ok")',
      timeoutMs: 30_000,
    })
    return {
      healthy: result.exitCode === 0,
      latencyMs: Math.round(performance.now() - started),
      version: result.exitCode === 0 ? result.stdout.trim() : undefined,
      capabilities: [...this.capabilities],
      error: result.exitCode === 0 ? undefined : result.stderr || result.stdout,
    }
  }

  async execute(request: RuntimeExecRequest): Promise<RuntimeExecResult> {
    const started = performance.now()
    const cwd = request.cwd || process.cwd()
    const child = await this.sandbox.spawnShell(buildCommand(request), cwd, [cwd, process.cwd()])
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', (chunk: Buffer) => {
      stdout += chunk.toString('utf8')
    })
    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8')
    })
    const exitCode = await new Promise<number>((resolve, reject) => {
      const timeout = request.timeoutMs
        ? setTimeout(() => {
            child.kill('SIGTERM')
            resolve(124)
          }, request.timeoutMs)
        : null
      child.on('error', reject)
      child.on('close', (code) => {
        if (timeout) clearTimeout(timeout)
        resolve(code ?? 0)
      })
    })
    return {
      exitCode,
      stdout,
      stderr,
      durationMs: Math.round(performance.now() - started),
    }
  }

  async teardown(): Promise<void> {
    // Containers are intentionally kept warm across app sessions.
  }
}
