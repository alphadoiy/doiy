import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import AdmZip from 'adm-zip'
import type { App } from 'electron'
import { v4 as uuidv4 } from 'uuid'
import type { AgentSkillResourceMeta } from './types'

const WORKSPACES_DIR = 'workspaces'
const SKILLS_DIR = 'skills'
const MAX_ZIP_BYTES = 25 * 1024 * 1024
const MAX_EXTRACTED_BYTES = 50 * 1024 * 1024
const MAX_FILES = 200
const MAX_TEXT_FILE_BYTES = 2 * 1024 * 1024
const ALLOWED_EXTENSIONS = new Set([
  '.txt',
  '.md',
  '.markdown',
  '.json',
  '.csv',
  '.tsv',
  '.yaml',
  '.yml',
  '.xml',
  '.html',
  '.css',
  '.js',
  '.ts',
  '.tsx',
  '.jsx',
  '.py',
  '.sh',
])

let skillStorageRoot: string | null = null

export interface StoredSkillBundle {
  id: string
  workspaceId: string
  relativeStoragePath: string
  absoluteStoragePath: string
  contentPath: string
  sourceZipPath?: string
  zipHash?: string
  manifestJson?: string
  skillMarkdown: string
  resources: AgentSkillResourceMeta[]
}

export function initSkillStorage(app: App): string {
  if (skillStorageRoot) return skillStorageRoot
  skillStorageRoot = path.join(app.getPath('userData'), WORKSPACES_DIR)
  fs.mkdirSync(skillStorageRoot, { recursive: true })
  return skillStorageRoot
}

export function getSkillStorageRoot(): string {
  if (!skillStorageRoot) {
    throw new Error('Skill storage not initialized. Call initSkillStorage() first.')
  }
  return skillStorageRoot
}

export function getWorkspaceSkillsPath(workspaceId: string): string {
  const root = getSkillStorageRoot()
  const safeWorkspaceId = safeSegment(workspaceId)
  const dir = path.join(root, safeWorkspaceId, SKILLS_DIR)
  fs.mkdirSync(dir, { recursive: true })
  return dir
}

export function resolveSkillStoragePath(relativePath: string): string {
  const root = getSkillStorageRoot()
  const resolved = path.resolve(root, relativePath)
  if (!isPathInside(resolved, root)) throw new Error('Skill path is outside workspace storage.')
  return resolved
}

export function createUserSkillBundle(input: {
  workspaceId: string
  content: string
}): StoredSkillBundle {
  assertTextSize(input.content, 'Skill content is too large.')
  const id = uuidv4()
  const base = getWorkspaceSkillsPath(input.workspaceId)
  const absoluteStoragePath = path.join(base, id)
  fs.mkdirSync(absoluteStoragePath, { recursive: true })
  const contentPath = 'SKILL.md'
  fs.writeFileSync(path.join(absoluteStoragePath, contentPath), input.content, 'utf8')
  return {
    absoluteStoragePath,
    contentPath,
    id,
    relativeStoragePath: toRelativeStoragePath(absoluteStoragePath),
    resources: [],
    skillMarkdown: input.content,
    workspaceId: input.workspaceId,
  }
}

export function createBuiltinSkillBundle(input: {
  workspaceId: string
  identifier: string
  content: string
}): StoredSkillBundle {
  assertTextSize(input.content, 'Skill content is too large.')
  const id = `builtin:${safeSegment(input.workspaceId)}:${safeSegment(input.identifier)}`
  const base = getWorkspaceSkillsPath(input.workspaceId)
  const absoluteStoragePath = path.join(base, `builtin-${safeSegment(input.identifier)}`)
  fs.mkdirSync(absoluteStoragePath, { recursive: true })
  const contentPath = 'SKILL.md'
  fs.writeFileSync(path.join(absoluteStoragePath, contentPath), input.content, 'utf8')
  return {
    absoluteStoragePath,
    contentPath,
    id,
    relativeStoragePath: toRelativeStoragePath(absoluteStoragePath),
    resources: [],
    skillMarkdown: input.content,
    workspaceId: input.workspaceId,
  }
}

export function updateSkillContent(storagePath: string, contentPath: string, content: string): void {
  assertTextSize(content, 'Skill content is too large.')
  const dir = resolveSkillStoragePath(storagePath)
  const target = safeJoin(dir, contentPath)
  fs.writeFileSync(target, content, 'utf8')
}

export function readSkillContent(storagePath: string, contentPath: string): string {
  const dir = resolveSkillStoragePath(storagePath)
  const target = safeJoin(dir, contentPath)
  const stat = fs.statSync(target)
  if (!stat.isFile()) throw new Error('Skill content path is not a file.')
  if (stat.size > MAX_TEXT_FILE_BYTES) throw new Error('Skill content file is too large.')
  return fs.readFileSync(target, 'utf8')
}

export function readSkillResource(storagePath: string, resourcePath: string): string {
  const dir = resolveSkillStoragePath(storagePath)
  const normalized = normalizeEntryName(resourcePath)
  if (!normalized.startsWith('references/')) {
    throw new Error('Skill resources can only be read from references/.')
  }
  const target = safeJoin(dir, normalized)
  const stat = fs.statSync(target)
  if (!stat.isFile()) throw new Error('Skill resource path is not a file.')
  if (stat.size > MAX_TEXT_FILE_BYTES) throw new Error('Skill resource is too large.')
  return fs.readFileSync(target, 'utf8')
}

export function deleteSkillBundle(storagePath: string): void {
  const dir = resolveSkillStoragePath(storagePath)
  fs.rmSync(dir, { force: true, recursive: true })
}

export function importSkillZip(input: {
  workspaceId: string
  zipPath: string
}): StoredSkillBundle {
  const zipStat = fs.statSync(input.zipPath)
  if (!zipStat.isFile()) throw new Error('Selected zip path is not a file.')
  if (zipStat.size > MAX_ZIP_BYTES) throw new Error('Skill zip is too large.')

  const zipHash = sha256File(input.zipPath)
  const zip = new AdmZip(input.zipPath)
  const entries = zip.getEntries().filter((entry) => !entry.isDirectory)
  if (entries.length === 0) throw new Error('Skill zip is empty.')
  if (entries.length > MAX_FILES) throw new Error('Skill zip contains too many files.')

  const rootPrefix = detectSingleRootPrefix(entries.map((entry) => normalizeEntryName(entry.entryName)))
  const files = entries.map((entry) => {
    const normalized = stripRootPrefix(normalizeEntryName(entry.entryName), rootPrefix)
    validateZipEntry(normalized, entry.header.size)
    return { entry, normalized }
  })

  const skillEntry = files.find((file) => file.normalized.toLowerCase() === 'skill.md')
    ?? files.find((file) => file.normalized.toLowerCase().endsWith('/skill.md'))
  if (!skillEntry) throw new Error('Skill zip must contain SKILL.md.')

  const totalBytes = files.reduce((sum, file) => sum + file.entry.header.size, 0)
  if (totalBytes > MAX_EXTRACTED_BYTES) throw new Error('Skill zip expands to too much data.')

  const id = uuidv4()
  const base = getWorkspaceSkillsPath(input.workspaceId)
  const absoluteStoragePath = path.join(base, id)
  fs.mkdirSync(absoluteStoragePath, { recursive: true })

  for (const file of files) {
    const target = safeJoin(absoluteStoragePath, file.normalized)
    fs.mkdirSync(path.dirname(target), { recursive: true })
    fs.writeFileSync(target, file.entry.getData())
  }

  const sourceZipPath = 'source.zip'
  fs.copyFileSync(input.zipPath, path.join(absoluteStoragePath, sourceZipPath))

  const contentPath = skillEntry.normalized
  const manifestEntry = files.find((file) => file.normalized.toLowerCase() === 'skill.json')
  const resources = files
    .filter((file) => file.normalized.startsWith('references/'))
    .map((file) => ({
      fileType: path.extname(file.normalized).slice(1) || 'text',
      path: file.normalized,
      size: file.entry.header.size,
    }))

  return {
    absoluteStoragePath,
    contentPath,
    id,
    manifestJson: manifestEntry ? fs.readFileSync(path.join(absoluteStoragePath, manifestEntry.normalized), 'utf8') : undefined,
    relativeStoragePath: toRelativeStoragePath(absoluteStoragePath),
    resources,
    skillMarkdown: fs.readFileSync(path.join(absoluteStoragePath, contentPath), 'utf8'),
    sourceZipPath,
    workspaceId: input.workspaceId,
    zipHash,
  }
}

function sha256File(filePath: string): string {
  const hash = crypto.createHash('sha256')
  hash.update(fs.readFileSync(filePath))
  return hash.digest('hex')
}

function assertTextSize(content: string, message: string): void {
  if (Buffer.byteLength(content, 'utf8') > MAX_TEXT_FILE_BYTES) throw new Error(message)
}

function safeSegment(value: string): string {
  const normalized = value.trim().replace(/[^a-zA-Z0-9_-]/g, '-')
  if (!normalized) throw new Error('Invalid workspace id.')
  return normalized
}

function toRelativeStoragePath(absolutePath: string): string {
  return path.relative(getSkillStorageRoot(), absolutePath).replace(/\\/g, '/')
}

function normalizeEntryName(entryName: string): string {
  return entryName.replace(/\\/g, '/').replace(/^\/+/, '')
}

function stripRootPrefix(entryName: string, rootPrefix: string | null): string {
  return rootPrefix && entryName.startsWith(rootPrefix) ? entryName.slice(rootPrefix.length) : entryName
}

function detectSingleRootPrefix(entryNames: string[]): string | null {
  const firstSegments = new Set(entryNames.map((name) => name.split('/')[0]).filter(Boolean))
  if (firstSegments.size !== 1) return null
  const first = Array.from(firstSegments)[0]
  if (entryNames.some((name) => name === 'SKILL.md' || name === 'skill.json')) return null
  return `${first}/`
}

function validateZipEntry(entryName: string, size: number): void {
  if (!entryName || entryName.includes('\0')) throw new Error('Skill zip contains an invalid file path.')
  if (entryName.startsWith('/') || entryName.split('/').includes('..')) {
    throw new Error('Skill zip contains unsafe paths.')
  }
  if (entryName.endsWith('/')) throw new Error('Skill zip contains an invalid file path.')
  if (size > MAX_TEXT_FILE_BYTES) throw new Error(`Skill zip file is too large: ${entryName}`)
  const ext = path.extname(entryName).toLowerCase()
  if (!ALLOWED_EXTENSIONS.has(ext)) throw new Error(`Unsupported skill resource type: ${entryName}`)
}

function safeJoin(root: string, relativePath: string): string {
  const normalized = normalizeEntryName(relativePath)
  if (normalized.startsWith('/') || normalized.split('/').includes('..')) {
    throw new Error('Path is outside skill storage.')
  }
  const resolved = path.resolve(root, normalized)
  if (!isPathInside(resolved, root)) throw new Error('Path is outside skill storage.')
  return resolved
}

function isPathInside(candidate: string, root: string): boolean {
  const rel = path.relative(root, candidate)
  return rel === '' || (!!rel && !rel.startsWith('..') && !path.isAbsolute(rel))
}
