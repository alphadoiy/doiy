import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { sanitizedRuntimeEnvironment } from '../environment'
import type {
  RuntimeHealthCheckResult,
  RuntimeProvisionResult,
  RuntimeDetectResult,
  RuntimeExecRequest,
  RuntimeExecResult,
  RuntimeProvider,
} from '../types'

const execFileAsync = promisify(execFile)

function normalizeRequest(request: RuntimeExecRequest): { file: string; args: string[] } {
  switch (request.mode) {
    case 'script':
      return { file: process.execPath, args: ['-e', request.content] }
    case 'module':
      return { file: process.execPath, args: ['-m', request.content] }
    case 'file':
      return { file: process.execPath, args: [request.content, ...(request.args ?? [])] }
    case 'command': {
      const parts = request.content.trim().split(/\s+/).filter(Boolean)
      if (parts.length === 0) throw new Error('Runtime command is empty')
      return { file: parts[0], args: parts.slice(1) }
    }
    default:
      throw new Error(`Unsupported runtime mode: ${String(request.mode)}`)
  }
}

function applySandbox(spec: { file: string; args: string[] }, request: RuntimeExecRequest): { file: string; args: string[] } {
  return request.sandbox
    ? { file: request.sandbox.command, args: [...request.sandbox.argsPrefix, spec.file, ...spec.args] }
    : spec
}

export class NodeRuntimeProvider implements RuntimeProvider {
  readonly id = 'node'
  readonly displayName = 'Node.js'
  readonly capabilities = ['node.core'] as const

  async detect(): Promise<RuntimeDetectResult> {
    return {
      available: true,
      version: process.version,
      executablePath: process.execPath,
      source: 'system',
    }
  }

  async provision(): Promise<RuntimeProvisionResult> {
    return { success: true, runtimePath: process.execPath }
  }

  async healthCheck(): Promise<RuntimeHealthCheckResult> {
    // Node runtime is the host process itself — always healthy, no subprocess needed.
    return {
      healthy: true,
      latencyMs: 0,
      version: process.version,
      capabilities: [...this.capabilities],
    }
  }

  async execute(request: RuntimeExecRequest): Promise<RuntimeExecResult> {
    const startedAt = Date.now()
    const { file, args } = applySandbox(normalizeRequest(request), request)
    const { stdout, stderr } = await execFileAsync(file, args, {
      cwd: request.cwd,
      env: request.env
        ? { ...(request.envPolicy === 'sanitized' ? sanitizedRuntimeEnvironment() : process.env), ...request.env }
        : request.envPolicy === 'sanitized' ? sanitizedRuntimeEnvironment() : process.env,
      timeout: request.timeoutMs,
      maxBuffer: 1024 * 1024 * 10,
      windowsHide: true,
    })

    return {
      exitCode: 0,
      stdout: stdout ?? '',
      stderr: stderr ?? '',
      durationMs: Date.now() - startedAt,
    }
  }

  async teardown(): Promise<void> {}
}
