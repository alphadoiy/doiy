export type RuntimeSandboxLaunch = {
  command: string
  argsPrefix: string[]
}

export type RuntimeSandboxPlan = {
  boundary: 'broker-guarded-process' | 'macos-sandbox-exec'
  launch?: RuntimeSandboxLaunch
  limitations: Array<
    | 'filesystem-isolation-unavailable'
    | 'filesystem-read-isolation-unavailable'
    | 'network-isolation-unavailable'
  >
}

export type RuntimeSandboxContext = {
  skillRoot: string
  artifactDir: string
  tempDir: string
  runtimeReadRoots?: string[]
}

export interface RuntimeSandboxDriver {
  readonly id: string
  plan(context: RuntimeSandboxContext): RuntimeSandboxPlan | null
}
