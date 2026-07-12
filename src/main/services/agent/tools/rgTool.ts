import fs from 'node:fs'
import path from 'node:path'
import { Type } from '@earendil-works/pi-ai'
import type { AgentTool, AgentToolResult } from '@earendil-works/pi-agent-core'
import { normalizePath, toReadableFilePath, isPathWithinRoots } from './pathUtils'

const MAX_TOOL_FILE_BYTES = 1024 * 1024
const MAX_SEARCH_FILES = 4000
const MAX_SEARCH_RESULTS = 200
const MAX_FILE_MATCHES = 20

export function createRgTool(roots: string[]): AgentTool {
  return {
    name: 'rg',
    label: 'Search Content',
    description: 'Search file content by JavaScript regular expression in workspace.',
    parameters: Type.Object({
      pattern: Type.String(),
      rootPath: Type.Optional(Type.String()),
      maxResults: Type.Optional(Type.Number({ minimum: 1, maximum: 500 })),
      caseInsensitive: Type.Optional(Type.Boolean()),
    }),
    execute: async (_toolCallId, rawParams): Promise<AgentToolResult<unknown>> => {
      const params = rawParams as { pattern: string; rootPath?: string; maxResults?: number; caseInsensitive?: boolean }
      const root = normalizePath(params.rootPath ?? process.cwd())
      if (!isPathWithinRoots(root, roots)) throw new Error('rootPath is outside workspace.')

      const flags = params.caseInsensitive ? 'i' : undefined
      const regex = new RegExp(params.pattern, flags)
      const maxResults = Math.min(500, Math.max(1, Math.floor(params.maxResults ?? MAX_SEARCH_RESULTS)))
      const matches: Array<{ path: string; line: number; content: string }> = []
      const stack = [root]
      let scanned = 0

      while (stack.length > 0 && matches.length < maxResults && scanned < MAX_SEARCH_FILES) {
        const current = stack.pop()
        if (!current) break
        const entries = fs.readdirSync(current, { withFileTypes: true })
        for (const entry of entries) {
          if (entry.name.startsWith('.')) continue
          const fullPath = path.join(current, entry.name)
          scanned += 1
          if (entry.isDirectory()) { stack.push(fullPath); continue }
          if (!entry.isFile()) continue
          const stat = fs.statSync(fullPath)
          if (stat.size > MAX_TOOL_FILE_BYTES) continue

          const content = fs.readFileSync(fullPath, 'utf8')
          const lines = content.split(/\r?\n/g)
          let fileMatches = 0
          for (let i = 0; i < lines.length; i += 1) {
            if (!regex.test(lines[i])) continue
            matches.push({ path: toReadableFilePath(fullPath, roots), line: i + 1, content: lines[i] })
            fileMatches += 1
            if (fileMatches >= MAX_FILE_MATCHES || matches.length >= maxResults) break
          }
        }
      }

      const result = { pattern: params.pattern, rootPath: toReadableFilePath(root, roots), matches }
      return { content: [{ type: 'text', text: JSON.stringify(result) }], details: result }
    },
  }
}
