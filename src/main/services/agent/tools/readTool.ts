import fs from 'node:fs'
import { Type } from '@earendil-works/pi-ai'
import type { AgentTool, AgentToolResult } from '@earendil-works/pi-agent-core'
import { normalizePath, toReadableFilePath, isPathWithinRoots } from './pathUtils'

const MAX_TOOL_FILE_BYTES = 1024 * 1024

export function createReadTool(roots: string[]): AgentTool {
  return {
    name: 'read',
    label: 'Read File',
    description: 'Read UTF-8 text files in workspace. Supports optional line range.',
    parameters: Type.Object({
      path: Type.String({ description: 'Absolute or workspace-relative path.' }),
      startLine: Type.Optional(Type.Number({ minimum: 1 })),
      endLine: Type.Optional(Type.Number({ minimum: 1 })),
    }),
    execute: async (_toolCallId, rawParams): Promise<AgentToolResult<any>> => {
      const params = rawParams as { path: string; startLine?: number; endLine?: number }
      const resolved = normalizePath(params.path)
      if (!isPathWithinRoots(resolved, roots)) throw new Error('Path is outside workspace.')
      const stat = fs.statSync(resolved)
      if (!stat.isFile()) throw new Error('Path is not a file.')
      if (stat.size > MAX_TOOL_FILE_BYTES) throw new Error('File is too large for read tool.')

      const content = fs.readFileSync(resolved, 'utf8')
      const lines = content.split(/\r?\n/g)
      const startLine = Math.max(1, Math.floor(params.startLine ?? 1))
      const endLine = Math.max(startLine, Math.floor(params.endLine ?? lines.length))
      const selected = lines.slice(startLine - 1, endLine)

      const result = {
        path: toReadableFilePath(resolved, roots),
        startLine,
        endLine: Math.min(endLine, lines.length),
        content: selected.join('\n'),
      }
      return { content: [{ type: 'text', text: JSON.stringify(result) }], details: result }
    },
  }
}
