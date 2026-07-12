import fs from 'node:fs'
import path from 'node:path'
import { Type } from '@earendil-works/pi-ai'
import type { AgentTool, AgentToolResult } from '@earendil-works/pi-agent-core'
import { normalizePath, toReadableFilePath, isPathWithinRoots } from './pathUtils'

const MAX_SEARCH_FILES = 4000

function globPatternToRegExp(pattern: string): RegExp {
  let source = ''

  for (let index = 0; index < pattern.length; index += 1) {
    const char = pattern[index]

    if (char === '*') {
      if (pattern[index + 1] === '*') {
        index += 1
        if (pattern[index + 1] === '/') {
          index += 1
          source += '(?:.*/)?'
        } else {
          source += '.*'
        }
      } else {
        source += '[^/]*'
      }
      continue
    }

    if (char === '?') {
      source += '[^/]'
      continue
    }

    source += char.replace(/[.+^${}()|[\]\\]/g, '\\$&')
  }

  return new RegExp(`^${source}$`)
}

function shouldIncludeHidden(pattern: string, root: string): boolean {
  const patternParts = pattern.replaceAll('\\', '/').split('/').filter(Boolean)
  return path.basename(root).startsWith('.') || patternParts.some((part) => part.startsWith('.'))
}

export function createGlobTool(roots: string[]): AgentTool {
  return {
    name: 'glob',
    label: 'Find Files',
    description: 'Find files by glob pattern in workspace.',
    parameters: Type.Object({
      pattern: Type.String({ description: 'Glob pattern like **/*.ts or src/**/*.tsx' }),
      rootPath: Type.Optional(Type.String()),
      maxResults: Type.Optional(Type.Number({ minimum: 1, maximum: 500 })),
    }),
    execute: async (_toolCallId, rawParams): Promise<AgentToolResult<unknown>> => {
      const params = rawParams as { pattern: string; rootPath?: string; maxResults?: number }
      const root = normalizePath(params.rootPath ?? process.cwd())
      if (!isPathWithinRoots(root, roots)) throw new Error('rootPath is outside workspace.')
      const pattern = params.pattern.trim()
      if (!pattern) throw new Error('pattern is required.')

      const maxResults = Math.min(500, Math.max(1, Math.floor(params.maxResults ?? 100)))
      const includeHidden = shouldIncludeHidden(pattern, root)
      const matcher = globPatternToRegExp(pattern)
      const files: string[] = []
      const stack = [root]
      let scanned = 0

      while (stack.length > 0 && files.length < maxResults && scanned < MAX_SEARCH_FILES) {
        const current = stack.pop()
        if (!current) break
        const entries = fs.readdirSync(current, { withFileTypes: true })
        for (const entry of entries) {
          if (!includeHidden && entry.name.startsWith('.')) continue
          const fullPath = path.join(current, entry.name)
          scanned += 1
          if (entry.isDirectory()) { stack.push(fullPath); continue }
          if (!entry.isFile()) continue
          const relative = toReadableFilePath(fullPath, [root])
          if (matcher.test(relative.replaceAll(path.sep, '/'))) {
            files.push(toReadableFilePath(fullPath, roots))
            if (files.length >= maxResults) break
          }
        }
      }

      const result = { pattern, rootPath: toReadableFilePath(root, roots), files }
      return { content: [{ type: 'text', text: JSON.stringify(result) }], details: result }
    },
  }
}
