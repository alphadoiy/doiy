import fs from 'node:fs'
import path from 'node:path'
import { Type } from '@earendil-works/pi-ai'
import type { AgentTool, AgentToolResult } from '@earendil-works/pi-agent-core'
import { normalizePath, toReadableFilePath, isPathWithinRoots } from './pathUtils'

const MAX_TOOL_FILE_BYTES = 1024 * 1024
const MAX_DIRECTORY_ENTRIES = 80

function skillDirectoryHint(resolved: string, roots: string[]): { slug: string; skillMdPath: string } | null {
  const skillMdPath = path.join(resolved, 'SKILL.md')
  if (!fs.existsSync(skillMdPath)) return null
  const segments = resolved.split(path.sep).filter(Boolean)
  const skillsIndex = segments.lastIndexOf('skills')
  const slug = skillsIndex >= 0 ? segments[skillsIndex + 1] : undefined
  if (!slug || skillsIndex !== segments.length - 2) return null
  return { slug, skillMdPath: toReadableFilePath(skillMdPath, roots) }
}

export function createReadTool(roots: string[]): AgentTool {
  return {
    name: 'read',
    label: 'Read File',
    description: 'Read UTF-8 text files in workspace. If given a directory, returns a compact listing and guidance.',
    parameters: Type.Object({
      path: Type.String({ description: 'Absolute or workspace-relative path.' }),
      startLine: Type.Optional(Type.Number({ minimum: 1 })),
      endLine: Type.Optional(Type.Number({ minimum: 1 })),
    }),
    execute: async (_toolCallId, rawParams): Promise<AgentToolResult<unknown>> => {
      const params = rawParams as { path: string; startLine?: number; endLine?: number }
      const resolved = normalizePath(params.path)
      if (!isPathWithinRoots(resolved, roots)) throw new Error('Path is outside workspace.')
      const stat = fs.statSync(resolved)
      if (stat.isDirectory()) {
        const allEntries = fs.readdirSync(resolved, { withFileTypes: true })
          .sort((a, b) => {
            if (a.isDirectory() !== b.isDirectory()) return a.isDirectory() ? -1 : 1
            return a.name.localeCompare(b.name)
          })
        const entries = allEntries.slice(0, MAX_DIRECTORY_ENTRIES).map((entry) => ({
          kind: entry.isDirectory() ? 'directory' : 'file',
          name: entry.name,
          path: toReadableFilePath(path.join(resolved, entry.name), roots),
        }))
        const skillHint = skillDirectoryHint(resolved, roots)
        const result = {
          kind: 'directory',
          path: toReadableFilePath(resolved, roots),
          entries,
          truncated: allEntries.length > entries.length,
          recommendedTool: skillHint ? 'read' : 'glob',
          skillSlug: skillHint?.slug,
          recommendedReadPath: skillHint?.skillMdPath,
          guidance: skillHint
            ? `This is an app-managed Skill directory. Read ${skillHint.skillMdPath} for the Skill instructions. Use glob/read for support files. Prefer skill_action_run for detected Skill runtime actions, and use shell only for commands that are not represented as actions.`
            : 'This path is a directory. Use glob for recursive discovery, or call read again with a specific file path from entries.',
        }
        return { content: [{ type: 'text', text: JSON.stringify(result) }], details: result }
      }
      if (!stat.isFile()) throw new Error('Path is not a regular file or directory.')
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
