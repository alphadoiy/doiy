import type {
  RuntimeCapability,
  RuntimeDetectResult,
  RuntimeHealthCheckResult,
  RuntimeProvisionOptions,
  RuntimeProvisionResult,
} from '@/shared/ipc'

// Re-export shared types so internal consumers can import from a single location.
export type {
  RuntimeCapability,
  RuntimeSource,
  RuntimeDetectResult,
  RuntimeProvisionOptions,
  RuntimeProvisionResult,
  RuntimeHealthCheckResult,
  RuntimeStatusSnapshot,
  RuntimeStatusChangedPayload,
} from '@/shared/ipc'

// ── Internal-only types (not exposed over IPC) ─────────────────────────────────

export interface RuntimeExecRequest {
  mode: 'script' | 'command' | 'module' | 'file'
  content: string
  args?: string[]
  cwd?: string
  env?: Record<string, string>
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
