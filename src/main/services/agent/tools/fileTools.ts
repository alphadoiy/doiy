import fs from 'node:fs'
import path from 'node:path'
import { Type } from '@earendil-works/pi-ai'
import type { AgentTool, AgentToolResult } from '@earendil-works/pi-agent-core'
import { diffArtifacts, scanArtifactCandidateRoots } from './artifactScan'
import { isPathWithinRoots, normalizePath, toReadableFilePath } from './pathUtils'

const MAX_INLINE_DOCUMENT_WRITE_CHARS = 12_000

type FileEdit = {
  oldText: string
  newText: string
}

type ReplacementRange = FileEdit & {
  end: number
  start: number
}

function ensureWorkspacePath(inputPath: string, roots: string[]): string {
  const resolved = normalizePath(inputPath)
  if (!isPathWithinRoots(resolved, roots)) throw new Error('Path is outside approved workspace roots.')
  return resolved
}

function looksLikeLongGeneratedDocument(filePath: string, content: string): boolean {
  if (content.length <= MAX_INLINE_DOCUMENT_WRITE_CHARS) return false
  const ext = path.extname(filePath).toLowerCase()
  if (ext === '.html' || ext === '.htm' || ext === '.md' || ext === '.json') return true
  return /<(?:!doctype|html|head|body|style|section)\b/i.test(content)
}

function longDocumentWriteGuidance(filePath: string, contentLength: number): string {
  return [
    `file_write content is too large for a single model-generated tool call (${contentLength} chars).`,
    `Target: ${filePath}`,
    'For long document or PDF deliverables, do not inline the complete HTML/Markdown in one file_write call.',
    'Split the source into smaller file_write calls using mode="append", or write a genuinely compact payload, then render or convert from the written file path.',
    'skill_action_run does not carry large document content; it should receive paths to files that already exist.',
    'For Kami PDF tasks: create the source/payload under .doiy/runtime/artifacts/skills, then call skill_action_run with skill="kami", actionId="render_pdf", and args like ["--input", "artifact://skills/<payload>.json", "--out-dir", "artifact://skills/<output-dir>"].',
  ].join('\n')
}

function stripBom(content: string): { bom: string; text: string } {
  return content.charCodeAt(0) === 0xfeff
    ? { bom: '\ufeff', text: content.slice(1) }
    : { bom: '', text: content }
}

function detectLineEnding(content: string): '\r\n' | '\n' {
  return content.includes('\r\n') ? '\r\n' : '\n'
}

function normalizeToLf(content: string): string {
  return content.replace(/\r\n/g, '\n')
}

function restoreLineEndings(content: string, lineEnding: '\r\n' | '\n'): string {
  return lineEnding === '\r\n' ? content.replace(/\n/g, '\r\n') : content
}

function findUniqueRange(content: string, edit: FileEdit): ReplacementRange {
  if (!edit.oldText) throw new Error('oldText must not be empty.')
  const oldText = normalizeToLf(edit.oldText)
  const start = content.indexOf(oldText)
  if (start < 0) throw new Error('oldText was not found in the target file.')
  if (content.indexOf(oldText, start + oldText.length) >= 0) {
    throw new Error('oldText must match exactly one location in the target file.')
  }
  return {
    oldText,
    newText: normalizeToLf(edit.newText),
    start,
    end: start + oldText.length,
  }
}

function applyEdits(original: string, edits: FileEdit[]): string {
  if (edits.length === 0) throw new Error('edits must contain at least one replacement.')
  const ranges = edits
    .map((edit) => findUniqueRange(original, edit))
    .sort((a, b) => a.start - b.start)

  for (let index = 1; index < ranges.length; index += 1) {
    const previous = ranges[index - 1]
    const current = ranges[index]
    if (previous && current && current.start < previous.end) {
      throw new Error('edits must not overlap. Merge nearby replacements into one edit.')
    }
  }

  let next = ''
  let cursor = 0
  for (const range of ranges) {
    next += original.slice(cursor, range.start)
    next += range.newText
    cursor = range.end
  }
  next += original.slice(cursor)
  return next
}

function firstChangedLine(before: string, after: string): number {
  const beforeLines = before.split('\n')
  const afterLines = after.split('\n')
  const max = Math.max(beforeLines.length, afterLines.length)
  for (let index = 0; index < max; index += 1) {
    if (beforeLines[index] !== afterLines[index]) return index + 1
  }
  return 1
}

function buildResult(
  toolCallId: string,
  sourceToolName: string,
  resolvedPath: string,
  roots: string[],
  beforeArtifacts: ReturnType<typeof scanArtifactCandidateRoots>,
): Record<string, unknown> {
  const artifacts = diffArtifacts(
    beforeArtifacts,
    scanArtifactCandidateRoots(path.dirname(resolvedPath), roots),
    toolCallId,
    sourceToolName,
  )
  const stat = fs.statSync(resolvedPath)
  return {
    path: toReadableFilePath(resolvedPath, roots),
    bytes: stat.size,
    artifacts,
  }
}

export function createFileWriteTool(roots: string[]): AgentTool {
  return {
    name: 'file_write',
    label: '写入文件',
    description: 'Create, overwrite, or append to a UTF-8 file inside approved workspace roots. Use this for generated HTML, Markdown, JSON, CSV, SVG, text, scripts, and other file artifacts instead of shell heredocs. For long generated documents, write smaller append chunks; skill_action_run should only receive paths to files already written.',
    parameters: Type.Object({
      path: Type.String({ description: 'Absolute or workspace-relative target file path.' }),
      content: Type.String({ description: 'UTF-8 content for this write or append operation.' }),
      mode: Type.Optional(Type.Union([
        Type.Literal('overwrite'),
        Type.Literal('append'),
      ], { description: 'Defaults to "overwrite". Use "append" for long files split into multiple chunks.' })),
    }),
    execute: async (toolCallId, rawParams): Promise<AgentToolResult<any>> => {
      const params = rawParams as { path: string; content: string; mode?: string }
      const resolved = ensureWorkspacePath(params.path, roots)
      if (looksLikeLongGeneratedDocument(resolved, params.content)) {
        throw new Error(longDocumentWriteGuidance(toReadableFilePath(resolved, roots), params.content.length))
      }
      const mode = params.mode ?? 'overwrite'
      if (mode !== 'overwrite' && mode !== 'append') {
        throw new Error(`Unsupported file_write mode: ${mode}`)
      }
      const existed = fs.existsSync(resolved)
      const beforeArtifacts = scanArtifactCandidateRoots(path.dirname(resolved), roots)
      fs.mkdirSync(path.dirname(resolved), { recursive: true })
      if (mode === 'append') {
        fs.appendFileSync(resolved, params.content, 'utf8')
      } else {
        fs.writeFileSync(resolved, params.content, 'utf8')
      }
      const result = {
        ...buildResult(toolCallId, 'file_write', resolved, roots, beforeArtifacts),
        action: mode === 'append' ? (existed ? 'appended' : 'created') : (existed ? 'overwritten' : 'created'),
        mode,
      }
      return { content: [{ type: 'text', text: JSON.stringify(result) }], details: result }
    },
  }
}

export function createFileEditTool(roots: string[]): AgentTool {
  return {
    name: 'file_edit',
    label: '编辑文件',
    description: 'Edit a UTF-8 file inside approved workspace roots with exact text replacements. Each oldText must match exactly once in the original file, and replacements must not overlap.',
    parameters: Type.Object({
      path: Type.String({ description: 'Absolute or workspace-relative file path to edit.' }),
      edits: Type.Array(Type.Object({
        oldText: Type.String({ description: 'Exact text to replace. Must match exactly once in the original file.' }),
        newText: Type.String({ description: 'Replacement text.' }),
      }), { minItems: 1, description: 'One or more exact replacements against the original file.' }),
    }),
    execute: async (toolCallId, rawParams): Promise<AgentToolResult<any>> => {
      const params = rawParams as { path: string; edits: FileEdit[] }
      const resolved = ensureWorkspacePath(params.path, roots)
      const beforeArtifacts = scanArtifactCandidateRoots(path.dirname(resolved), roots)
      const rawContent = fs.readFileSync(resolved, 'utf8')
      const { bom, text } = stripBom(rawContent)
      const lineEnding = detectLineEnding(text)
      const original = normalizeToLf(text)
      const next = applyEdits(original, params.edits)
      if (next === original) throw new Error('edits did not change the target file.')
      fs.writeFileSync(resolved, bom + restoreLineEndings(next, lineEnding), 'utf8')
      const result = {
        ...buildResult(toolCallId, 'file_edit', resolved, roots, beforeArtifacts),
        edits: params.edits.length,
        firstChangedLine: firstChangedLine(original, next),
      }
      return { content: [{ type: 'text', text: JSON.stringify(result) }], details: result }
    },
  }
}
