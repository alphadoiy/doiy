import fs from 'node:fs'
import path from 'node:path'
import type { App } from 'electron'
import type { ArtifactFileKind, ArtifactReadResult, ArtifactRef } from '@/shared/ipc'
import { loadAgentWorkspaceSettings } from '../preferences/PreferenceService'

const TEXT_EXTENSIONS = new Set(['.txt', '.log', '.json', '.csv', '.tsv', '.xml', '.yaml', '.yml'])
const MARKDOWN_EXTENSIONS = new Set(['.md', '.markdown'])
const IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg'])
const SPREADSHEET_EXTENSIONS = new Set(['.xlsx', '.xls', '.csv', '.tsv'])
const ARCHIVE_EXTENSIONS = new Set(['.zip', '.tar', '.gz', '.tgz'])
const MAX_TEXT_BYTES = 2 * 1024 * 1024
const MAX_BINARY_BYTES = 64 * 1024 * 1024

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

export function getArtifactKind(filePath: string): ArtifactFileKind {
  const ext = path.extname(filePath).toLowerCase()
  if (ext === '.pdf') return 'pdf'
  if (MARKDOWN_EXTENSIONS.has(ext)) return 'markdown'
  if (ext === '.html' || ext === '.htm') return 'html'
  if (IMAGE_EXTENSIONS.has(ext)) return 'image'
  if (SPREADSHEET_EXTENSIONS.has(ext)) return 'spreadsheet'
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
