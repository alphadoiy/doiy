import type {
  RuntimeCapability,
  RuntimeDetectResult,
  RuntimeHealthCheckResult,
  RuntimeProvisionProgressSnapshot,
  RuntimeProvisionResult,
} from '@/shared/ipc'
import type { RuntimeSandboxLaunch } from './sandbox/types'

// Re-export shared types so internal consumers can import from a single location.
export type {
  RuntimeCapability,
  RuntimeSource,
  RuntimeDetectResult,
  RuntimeProvisionResult,
  RuntimeHealthCheckResult,
  RuntimeStatusSnapshot,
  RuntimeStatusChangedPayload,
  RuntimeProvisionProgressSnapshot,
  RuntimeProvisionProgressChangedPayload,
} from '@/shared/ipc'

// ── Internal-only types (not exposed over IPC) ─────────────────────────────────

export interface RuntimeProvisionOptions {
  packages?: string[]
  onProgress?: (progress: Partial<RuntimeProvisionProgressSnapshot>) => void
}

export interface RuntimeExecRequest {
  mode: 'script' | 'command' | 'module' | 'file'
  content: string
  args?: string[]
  cwd?: string
  env?: Record<string, string>
  envPolicy?: 'inherit' | 'sanitized'
  sandbox?: RuntimeSandboxLaunch
  timeoutMs?: number
  stdin?: string
}

export interface RuntimeExecResult {
  exitCode: number
  stdout: string
  stderr: string
  durationMs: number
  structured?: unknown
}

export interface RuntimeProvider {
  readonly id: string
  readonly displayName: string
  readonly capabilities: readonly RuntimeCapability[]

  detect(): Promise<RuntimeDetectResult>
  provision(options?: RuntimeProvisionOptions): Promise<RuntimeProvisionResult>
  healthCheck(): Promise<RuntimeHealthCheckResult>
  execute(request: RuntimeExecRequest): Promise<RuntimeExecResult>
  teardown(): Promise<void>
}
