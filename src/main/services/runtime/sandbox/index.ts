import { MacSandboxExecDriver } from './MacSandboxExecDriver'
import type { RuntimeSandboxContext, RuntimeSandboxPlan } from './types'

const drivers = [
  new MacSandboxExecDriver(),
]
const runtimeReadRoots = new Set<string>()

export function registerRuntimeSandboxReadRoot(root: string): void {
  runtimeReadRoots.add(root)
}

export function resolveRuntimeSandboxPlan(context: RuntimeSandboxContext): RuntimeSandboxPlan {
  const resolvedContext = {
    ...context,
    runtimeReadRoots: [...runtimeReadRoots, ...(context.runtimeReadRoots ?? [])],
  }
  for (const driver of drivers) {
    const plan = driver.plan(resolvedContext)
    if (plan) return plan
  }
  if (process.env.DOIY_ALLOW_UNSANDBOXED_SKILL_ACTIONS !== '1') {
    throw new Error('OS sandbox is required but no compatible sandbox driver is available. Set DOIY_ALLOW_UNSANDBOXED_SKILL_ACTIONS=1 only for local development.')
  }
  return {
    boundary: 'broker-guarded-process',
    limitations: [
      'filesystem-isolation-unavailable',
      'network-isolation-unavailable',
    ],
  }
}
