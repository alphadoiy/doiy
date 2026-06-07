import fs from 'node:fs'
import path from 'node:path'
import type { App } from 'electron'
import type { ArtifactDeleteResult, ArtifactFileKind, ArtifactListResult, ArtifactReadResult, ArtifactRef, ChatMessagePart } from '@/shared/ipc'
import { getDatabase } from '../database'
import { loadAgentWorkspaceSettings } from '../preferences/PreferenceService'

const TEXT_EXTENSIONS = new Set(['.txt', '.log', '.json', '.csv', '.tsv', '.xml', '.yaml', '.yml'])
const MARKDOWN_EXTENSIONS = new Set(['.md', '.markdown'])
const IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg'])
const SPREADSHEET_EXTENSIONS = new Set(['.xlsx', '.xls', '.csv', '.tsv'])
const PRESENTATION_EXTENSIONS = new Set(['.pptx', '.ppt'])
const ARCHIVE_EXTENSIONS = new Set(['.zip', '.tar', '.gz', '.tgz'])
const SKIPPED_SCAN_DIRECTORIES = new Set([
  '.git',
  '.next',
  '.turbo',
  '.vite',
  'build',
  'coverage',
  'dist',
  'node_modules',
  'out',
])
const MAX_TEXT_BYTES = 2 * 1024 * 1024
const MAX_BINARY_BYTES = 64 * 1024 * 1024
const MAX_ARTIFACTS = 500
const MAX_SCAN_DEPTH = 8

function normalizeRoot(root: string): string {
  return path.resolve(root)
}

function isWithinRoot(filePath: string, root: string): boolean {
  const rel = path.relative(normalizeRoot(root), path.resolve(filePath))
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))
}

export function getArtifactRoots(app: App): string[] {
  const workspace = loadAgentWorkspaceSettings(app)
  return [process.cwd(), ...workspace.additionalWorkingDirectories]
    .map(normalizeRoot)
    .filter((item, index, all) => all.indexOf(item) === index)
}

export function assertArtifactPathAllowed(app: App, filePath: string): string {
  const resolved = path.resolve(filePath)
  if (!getArtifactRoots(app).some((root) => isWithinRoot(resolved, root))) {
    throw new Error('Artifact path is outside approved workspace roots.')
  }
  return resolved
}

function getArtifactScanRoots(app: App): string[] {
  return getArtifactRoots(app)
    .flatMap((root) => [path.join(root, '.doiy', 'runtime', 'artifacts')])
    .map(normalizeRoot)
    .filter((root, index, all) => all.indexOf(root) === index)
}

function isArtifactStoragePath(app: App, filePath: string): boolean {
  return getArtifactScanRoots(app).some((root) => isWithinRoot(filePath, root))
}

function assertArtifactPathDeletable(app: App, filePath: string): string {
  const resolved = assertArtifactPathAllowed(app, filePath)
  if (!isArtifactStoragePath(app, resolved)) {
    throw new Error('Only files inside artifact storage can be deleted from the artifact manager.')
  }
  return resolved
}

export function getArtifactKind(filePath: string): ArtifactFileKind {
  const ext = path.extname(filePath).toLowerCase()
  if (ext === '.pdf') return 'pdf'
  if (MARKDOWN_EXTENSIONS.has(ext)) return 'markdown'
  if (ext === '.html' || ext === '.htm') return 'html'
  if (IMAGE_EXTENSIONS.has(ext)) return 'image'
  if (SPREADSHEET_EXTENSIONS.has(ext)) return 'spreadsheet'
  if (PRESENTATION_EXTENSIONS.has(ext)) return 'presentation'
  if (TEXT_EXTENSIONS.has(ext)) return 'text'
  if (ARCHIVE_EXTENSIONS.has(ext)) return 'archive'
  return 'other'
}

export function getArtifactMimeType(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase()
  switch (ext) {
    case '.pdf':
      return 'application/pdf'
    case '.md':
    case '.markdown':
      return 'text/markdown'
    case '.html':
    case '.htm':
      return 'text/html'
    case '.png':
      return 'image/png'
    case '.jpg':
    case '.jpeg':
      return 'image/jpeg'
    case '.gif':
      return 'image/gif'
    case '.webp':
      return 'image/webp'
    case '.svg':
      return 'image/svg+xml'
    case '.csv':
      return 'text/csv'
    case '.tsv':
      return 'text/tab-separated-values'
    case '.json':
      return 'application/json'
    case '.xlsx':
      return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    case '.xls':
      return 'application/vnd.ms-excel'
    case '.pptx':
      return 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
    case '.ppt':
      return 'application/vnd.ms-powerpoint'
    case '.zip':
      return 'application/zip'
    default:
      return getArtifactKind(filePath) === 'text' ? 'text/plain' : 'application/octet-stream'
  }
}

export function toArtifactRef(filePath: string, options?: {
  sourceToolCallId?: string
  sourceToolName?: string
  title?: string
}): ArtifactRef {
  const resolved = path.resolve(filePath)
  const stat = fs.statSync(resolved)
  return {
    id: `artifact:${resolved}`,
    title: options?.title?.trim() || path.basename(resolved),
    path: resolved,
    kind: getArtifactKind(resolved),
    mimeType: getArtifactMimeType(resolved),
    fileSize: stat.size,
    updatedAt: stat.mtimeMs,
    sourceToolCallId: options?.sourceToolCallId,
    sourceToolName: options?.sourceToolName,
  }
}

function collectArtifactsFromRoot(root: string, artifacts: Map<string, ArtifactRef>): void {
  if (!fs.existsSync(root)) return

  const stack: Array<{ dir: string; depth: number }> = [{ dir: root, depth: 0 }]
  while (stack.length > 0 && artifacts.size < MAX_ARTIFACTS) {
    const current = stack.pop()
    if (!current) continue

    let entries: fs.Dirent[]
    try {
      entries = fs.readdirSync(current.dir, { withFileTypes: true })
    } catch {
      continue
    }

    for (const entry of entries) {
      if (artifacts.size >= MAX_ARTIFACTS) break
      const filePath = path.join(current.dir, entry.name)
      if (entry.isDirectory()) {
        if (current.depth >= MAX_SCAN_DEPTH || SKIPPED_SCAN_DIRECTORIES.has(entry.name)) continue
        stack.push({ dir: filePath, depth: current.depth + 1 })
        continue
      }
      if (!entry.isFile() || getArtifactKind(filePath) === 'other') continue

      try {
        const artifact = toArtifactRef(filePath)
        artifacts.set(artifact.path, artifact)
      } catch {
        continue
      }
    }
  }
}

function collectArtifactsFromChatHistory(app: App, artifacts: Map<string, ArtifactRef>): void {
  const db = getDatabase()
  const rows = db.prepare(`
    SELECT parts_json
    FROM chat_messages
    WHERE role = 'assistant'
    ORDER BY updated_at DESC
    LIMIT 1000
  `).all() as Array<{ parts_json: string }>

  for (const row of rows) {
    let parts: ChatMessagePart[]
    try {
      const parsed = JSON.parse(row.parts_json)
      parts = Array.isArray(parsed) ? (parsed as ChatMessagePart[]) : []
    } catch {
      continue
    }

    for (const part of parts) {
      if (part.type !== 'artifact') continue
      try {
        const resolved = assertArtifactPathAllowed(app, part.artifact.path)
        if (!isArtifactStoragePath(app, resolved)) continue
        if (!fs.existsSync(resolved)) continue
        const artifact = toArtifactRef(resolved, {
          sourceToolCallId: part.artifact.sourceToolCallId,
          sourceToolName: part.artifact.sourceToolName,
          title: part.artifact.title,
        })
        artifacts.set(artifact.path, artifact)
      } catch {
        continue
      }
    }
  }
}

export function listArtifacts(app: App): ArtifactListResult {
  const artifacts = new Map<string, ArtifactRef>()
  collectArtifactsFromChatHistory(app, artifacts)
  for (const root of getArtifactScanRoots(app)) {
    collectArtifactsFromRoot(root, artifacts)
  }

  return {
    artifacts: Array.from(artifacts.values()).sort((a, b) => b.updatedAt - a.updatedAt),
  }
}

export function readArtifact(app: App, filePath: string): ArtifactReadResult {
  const resolved = assertArtifactPathAllowed(app, filePath)
  const stat = fs.statSync(resolved)
  if (!stat.isFile()) throw new Error('Artifact path is not a file.')

  const artifact = toArtifactRef(resolved)
  const isText = artifact.kind === 'markdown' || artifact.kind === 'html' || artifact.kind === 'text'
  const maxBytes = isText ? MAX_TEXT_BYTES : MAX_BINARY_BYTES
  if (stat.size > maxBytes) {
    throw new Error(`Artifact is too large to preview: ${stat.size} bytes.`)
  }

  return {
    artifact,
    content: isText
      ? fs.readFileSync(resolved, 'utf8')
      : (() => {
          const buffer = fs.readFileSync(resolved)
          return buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength)
        })(),
  }
}

export function deleteArtifact(app: App, filePath: string): ArtifactDeleteResult {
  const resolved = assertArtifactPathDeletable(app, filePath)
  const stat = fs.statSync(resolved)
  if (!stat.isFile()) throw new Error('Artifact path is not a file.')

  const artifact = toArtifactRef(resolved)
  fs.unlinkSync(resolved)
  return { artifact }
}
