import fs from 'node:fs'
import path from 'node:path'
import type { ArtifactRef } from '@/shared/ipc'
import { getArtifactKind, toArtifactRef } from '../../artifacts'
import { isPathWithinRoots } from './pathUtils'

const MAX_SCAN_FILES = 1000
const MAX_SCAN_DEPTH = 4
const MAX_ARTIFACTS = 12
const ARTIFACT_EXTENSIONS = new Set([
  '.pdf',
  '.md',
  '.markdown',
  '.html',
  '.htm',
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.webp',
  '.svg',
  '.xlsx',
  '.xls',
  '.csv',
  '.tsv',
  '.txt',
  '.json',
  '.zip',
  '.gz',
  '.tgz',
])
const IGNORED_DIRS = new Set(['.git', 'node_modules', 'dist', 'build', '.vite'])

export type FileSnapshot = {
  mtimeMs: number
  size: number
}

function shouldTrackArtifact(filePath: string): boolean {
  const ext = path.extname(filePath).toLowerCase()
  if (!ARTIFACT_EXTENSIONS.has(ext)) return false
  return getArtifactKind(filePath) !== 'other'
}

function scanArtifactCandidates(root: string, roots: string[]): Map<string, FileSnapshot> {
  const result = new Map<string, FileSnapshot>()

  function visit(dir: string, depth: number): void {
    if (result.size >= MAX_SCAN_FILES || depth > MAX_SCAN_DEPTH) return
    let entries: fs.Dirent[]
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }

    for (const entry of entries) {
      if (result.size >= MAX_SCAN_FILES) return
      const fullPath = path.join(dir, entry.name)
      if (entry.isDirectory()) {
        if (!IGNORED_DIRS.has(entry.name)) visit(fullPath, depth + 1)
        continue
      }
      if (!entry.isFile() || !shouldTrackArtifact(fullPath) || !isPathWithinRoots(fullPath, roots)) continue
      try {
        const stat = fs.statSync(fullPath)
        result.set(fullPath, { mtimeMs: stat.mtimeMs, size: stat.size })
      } catch {
        // Ignore files that disappeared during the scan.
      }
    }
  }

  visit(root, 0)
  return result
}

export function scanArtifactCandidateRoots(workDir: string, roots: string[]): Map<string, FileSnapshot> {
  const scanRoots = [
    workDir,
    ...roots.map((root) => path.join(root, '.doiy', 'runtime', 'artifacts', 'skills')),
  ]

  const merged = new Map<string, FileSnapshot>()
  for (const root of scanRoots.map((item) => path.resolve(item)).filter((item, index, all) => all.indexOf(item) === index)) {
    for (const [filePath, snapshot] of scanArtifactCandidates(root, roots)) {
      merged.set(filePath, snapshot)
    }
  }
  return merged
}

export function diffArtifacts(
  before: Map<string, FileSnapshot>,
  after: Map<string, FileSnapshot>,
  toolCallId: string,
  sourceToolName: string,
): ArtifactRef[] {
  const artifacts: ArtifactRef[] = []
  for (const [filePath, snapshot] of after) {
    const previous = before.get(filePath)
    if (previous && previous.mtimeMs === snapshot.mtimeMs && previous.size === snapshot.size) continue
    try {
      artifacts.push(toArtifactRef(filePath, { sourceToolCallId: toolCallId, sourceToolName }))
    } catch {
      // Ignore candidates that cannot be stat'ed or classified.
    }
  }
  return artifacts
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, MAX_ARTIFACTS)
}
