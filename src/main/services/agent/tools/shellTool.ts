import { Type } from '@mariozechner/pi-ai'
import type { AgentTool, AgentToolResult } from '@mariozechner/pi-agent-core'
import { ShellProcessManager } from './shellProcessManager'

const managers = new Map<string, ShellProcessManager>()
const MANAGER_RETENTION_MS = 20 * 60_000

function managerKey(roots: string[], operationId?: string): string {
  return `${operationId ?? 'global'}\n${roots.join('\n')}`
}

function getShellProcessManager(roots: string[], operationId?: string): ShellProcessManager {
  const key = managerKey(roots, operationId)
  const existing = managers.get(key)
  if (existing) return existing
  const manager = new ShellProcessManager(roots)
  managers.set(key, manager)
  scheduleManagerCleanup(key, manager)
  return manager
}

function scheduleManagerCleanup(key: string, manager: ShellProcessManager): void {
  const cleanupTimer = setTimeout(() => {
    if (manager.isIdle()) {
      managers.delete(key)
      return
    }
    scheduleManagerCleanup(key, manager)
  }, MANAGER_RETENTION_MS)
  cleanupTimer.unref?.()
}

export function createShellTool(roots: string[], operationId?: string, manager = getShellProcessManager(roots, operationId)): AgentTool {
  return {
    name: 'shell',
    label: '执行命令',
    description: 'Execute a shell command in the workspace directory. Use for running scripts, git operations, or inspecting system state. Supports foreground commands and background commands that return a shellId for later polling.',
    parameters: Type.Object({
      command: Type.String({ description: 'Shell command to execute.' }),
      cwd: Type.Optional(Type.String({ description: 'Working directory (defaults to workspace root).' })),
      runInBackground: Type.Optional(Type.Boolean({ description: 'Start the command in the background and return a shellId for shell_output/shell_kill.' })),
      timeoutMs: Type.Optional(Type.Number({ description: 'Foreground command timeout in milliseconds. Defaults to 30000 and is capped.' })),
    }),
    execute: async (_toolCallId, rawParams, signal?): Promise<AgentToolResult<unknown>> => {
      const params = rawParams as { command: string; cwd?: string; runInBackground?: boolean; timeoutMs?: number }
      const result = await manager.run(params, signal)
      return { content: [{ type: 'text', text: JSON.stringify(result) }], details: result }
    },
  }
}

export function createShellOutputTool(roots: string[], operationId?: string, manager = getShellProcessManager(roots, operationId)): AgentTool {
  return {
    name: 'shell_output',
    label: '读取命令输出',
    description: 'Read incremental stdout/stderr from a background shell command started by shell with runInBackground.',
    parameters: Type.Object({
      shellId: Type.String({ description: 'Shell ID returned by a background shell call.' }),
      filter: Type.Optional(Type.String({ description: 'Optional regular expression used to filter output lines.' })),
    }),
    execute: async (_toolCallId, rawParams): Promise<AgentToolResult<unknown>> => {
      const params = rawParams as { shellId: string; filter?: string }
      const result = manager.getOutput(params.shellId, params.filter)
      return { content: [{ type: 'text', text: JSON.stringify(result) }], details: result }
    },
  }
}

export function createShellKillTool(roots: string[], operationId?: string, manager = getShellProcessManager(roots, operationId)): AgentTool {
  return {
    name: 'shell_kill',
    label: '终止命令',
    description: 'Kill a background shell command started by shell with runInBackground.',
    parameters: Type.Object({
      shellId: Type.String({ description: 'Shell ID returned by a background shell call.' }),
    }),
    execute: async (_toolCallId, rawParams): Promise<AgentToolResult<unknown>> => {
      const params = rawParams as { shellId: string }
      const result = manager.kill(params.shellId)
      return { content: [{ type: 'text', text: JSON.stringify(result) }], details: result }
    },
  }
}
