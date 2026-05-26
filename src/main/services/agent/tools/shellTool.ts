import { execFile } from 'node:child_process'
import { Type } from '@earendil-works/pi-ai'
import type { AgentTool, AgentToolResult } from '@earendil-works/pi-agent-core'

const MAX_OUTPUT_CHARS = 8000
const TIMEOUT_MS = 30_000

export function createShellTool(roots: string[]): AgentTool {
  return {
    name: 'shell',
    label: '执行命令',
    description: 'Execute a shell command in the workspace directory. Use for running scripts, git operations, or inspecting system state. Commands that take longer than 30 seconds will be killed.',
    parameters: Type.Object({
      command: Type.String({ description: 'Shell command to execute.' }),
      cwd: Type.Optional(Type.String({ description: 'Working directory (defaults to workspace root).' })),
    }),
    execute: async (_toolCallId, rawParams, signal?): Promise<AgentToolResult<any>> => {
      const params = rawParams as { command: string; cwd?: string }
      const workDir = params.cwd || roots[0] || process.cwd()

      return new Promise((resolve, reject) => {
        const shell = process.platform === 'win32' ? 'cmd' : '/bin/sh'
        const shellArgs = process.platform === 'win32' ? ['/c', params.command] : ['-c', params.command]

        const child = execFile(shell, shellArgs, {
          cwd: workDir,
          timeout: TIMEOUT_MS,
          maxBuffer: 1024 * 1024,
          env: { ...process.env, LANG: 'en_US.UTF-8' },
        }, (error, stdout, stderr) => {
          const output = (stdout || '').slice(0, MAX_OUTPUT_CHARS)
          const errorOutput = (stderr || '').slice(0, MAX_OUTPUT_CHARS)
          const exitCode = error?.code ?? (error ? 1 : 0)

          const result = {
            command: params.command,
            exitCode,
            stdout: output,
            stderr: errorOutput,
          }

          if (error && !stdout && !stderr) {
            reject(new Error(`Command failed: ${error.message}`))
          } else {
            resolve({ content: [{ type: 'text', text: JSON.stringify(result) }], details: result })
          }
        })

        if (signal) {
          signal.addEventListener('abort', () => child.kill(), { once: true })
        }
      })
    },
  }
}
