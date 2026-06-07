import fs from 'node:fs'
import path from 'node:path'
import { EventEmitter } from 'node:events'
import JSZip from 'jszip'
import { formatSkillInvocation, type Skill } from '@earendil-works/pi-agent-core'
import type {
  CreateSkillInput,
  SkillDetail,
  SkillFileEntry,
  SkillMention,
  SkillSummary,
  UpdateSkillInput,
} from '@/shared/ipc'
import { BUILTIN_SKILL_VERSION, BUILTIN_SKILLS, RETIRED_BUILTIN_SKILLS } from './builtinSkills'
import {
  readResolvedSkillRuntimeManifest,
  REVIEW_FILE,
  resolveSkillRuntimeManifest,
  RESOLVED_MANIFEST_FILE,
} from './SkillManifestResolver'

const SKILLS_DIR = path.join('.doiy', 'skills')
const SKILL_FILE = 'SKILL.md'
const META_FILE = '.doiy-skill.json'
const BUILTINS_MARKER_FILE = '.doiy-builtins.json'
const MAX_CONTEXT_SKILLS = 8
const MAX_SKILL_MD_CHARS = 18_000
const MAX_AVAILABLE_SKILLS = 80
const MAX_ZIP_FILE_BYTES = 25_000_000

type SkillsChangedEvent = {
  action: 'create' | 'update' | 'toggle' | 'delete' | 'import' | 'seed'
  slugs: string[]
  timestamp: number
}

const skillEvents = new EventEmitter()

type SkillMeta = {
  enabled: boolean
  createdAt: number
  updatedAt: number
}

type Frontmatter = Record<string, string>

type BuiltinsMarker = {
  version: number
  installed: string[]
}

function now(): number {
  return Date.now()
}

function emitSkillsChanged(action: SkillsChangedEvent['action'], slugs: string[]): void {
  skillEvents.emit('changed', { action, slugs, timestamp: now() } satisfies SkillsChangedEvent)
}

export function onSkillsChanged(listener: (event: SkillsChangedEvent) => void): () => void {
  skillEvents.on('changed', listener)
  return () => skillEvents.off('changed', listener)
}

function workspaceRoot(): string {
  return process.cwd()
}

function skillsRoot(root = workspaceRoot()): string {
  return path.join(root, SKILLS_DIR)
}

function ensureDir(dir: string): void {
  fs.mkdirSync(dir, { recursive: true })
}

function slugify(value: string): string {
  const ascii = value
    .trim()
    .toLowerCase()
    .replace(/['"]/g, '')
    .replace(/[^a-z0-9\u4e00-\u9fa5]+/g, '-')
    .replace(/^-+|-+$/g, '')
  return ascii || `skill-${now()}`
}

function safeSegment(value: string): string {
  return value.replace(/\\/g, '/').split('/').filter(Boolean).join('/')
}

function assertSlug(slug: string): string {
  const normalized = safeSegment(slug)
  if (!normalized || normalized.includes('/') || normalized.includes('..')) {
    throw new Error('Invalid skill slug.')
  }
  return normalized
}

function uniqueSlug(base: string, root = skillsRoot()): string {
  const normalized = slugify(base)
  let candidate = normalized
  let index = 2
  while (fs.existsSync(path.join(root, candidate))) {
    candidate = `${normalized}-${index}`
    index += 1
  }
  return candidate
}

function readMeta(dir: string): SkillMeta {
  const fallback: SkillMeta = { enabled: true, createdAt: now(), updatedAt: now() }
  const metaPath = path.join(dir, META_FILE)
  if (!fs.existsSync(metaPath)) return fallback
  try {
    const parsed = JSON.parse(fs.readFileSync(metaPath, 'utf8')) as Partial<SkillMeta>
    return {
      enabled: parsed.enabled !== false,
      createdAt: typeof parsed.createdAt === 'number' ? parsed.createdAt : fallback.createdAt,
      updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : fallback.updatedAt,
    }
  } catch {
    return fallback
  }
}

function writeMeta(dir: string, meta: SkillMeta): void {
  fs.writeFileSync(path.join(dir, META_FILE), `${JSON.stringify(meta, null, 2)}\n`, 'utf8')
}

function readBuiltinsMarker(root: string): BuiltinsMarker {
  const markerPath = path.join(root, BUILTINS_MARKER_FILE)
  if (!fs.existsSync(markerPath)) return { version: 0, installed: [] }
  try {
    const parsed = JSON.parse(fs.readFileSync(markerPath, 'utf8')) as Partial<BuiltinsMarker>
    return {
      version: typeof parsed.version === 'number' ? parsed.version : 0,
      installed: Array.isArray(parsed.installed)
        ? parsed.installed.filter((item): item is string => typeof item === 'string')
        : [],
    }
  } catch {
    return { version: 0, installed: [] }
  }
}

function writeBuiltinsMarker(root: string, marker: BuiltinsMarker): void {
  fs.writeFileSync(path.join(root, BUILTINS_MARKER_FILE), `${JSON.stringify(marker, null, 2)}\n`, 'utf8')
}

function parseFrontmatter(markdown: string): { data: Frontmatter; body: string } {
  if (!markdown.startsWith('---')) return { data: {}, body: markdown }
  const end = markdown.indexOf('\n---', 3)
  if (end < 0) return { data: {}, body: markdown }
  const raw = markdown.slice(3, end).trim()
  const data: Frontmatter = {}
  for (const line of raw.split(/\r?\n/)) {
    const match = line.match(/^([A-Za-z0-9_-]+):\s*(.*)$/)
    if (!match) continue
    data[match[1]] = match[2].replace(/^["']|["']$/g, '').trim()
  }
  return { data, body: markdown.slice(end + 4).trimStart() }
}

function frontmatterValue(data: Frontmatter, keys: string[]): string | undefined {
  for (const key of keys) {
    const value = data[key]
    if (value?.trim()) return value.trim()
  }
  return undefined
}

function firstHeading(markdown: string): string | undefined {
  const match = markdown.match(/^\s*#\s+(.+)$/m)
  return match?.[1]?.trim()
}

function skillMdFor(input: CreateSkillInput): string {
  const name = input.name.trim()
  const description = input.description?.trim() || `Use this skill when the user explicitly asks for ${name}.`
  const content = input.content?.trim()
  if (content?.startsWith('---')) return `${content}\n`
  return [
    '---',
    `name: ${name}`,
    `description: ${description}`,
    '---',
    '',
    `# ${name}`,
    '',
    content || 'Describe the workflow, constraints, and any supporting files this skill should use.',
    '',
  ].join('\n')
}

function fileEntries(dir: string, rel = ''): SkillFileEntry[] {
  const abs = path.join(dir, rel)
  const entries = fs.readdirSync(abs, { withFileTypes: true })
  const result: SkillFileEntry[] = []
  for (const entry of entries) {
    if (entry.name === META_FILE) continue
    if (entry.name === RESOLVED_MANIFEST_FILE) continue
    if (entry.name === REVIEW_FILE) continue
    const childRel = rel ? `${rel}/${entry.name}` : entry.name
    const childAbs = path.join(dir, childRel)
    const stat = fs.statSync(childAbs)
    result.push({
      kind: entry.isDirectory() ? 'directory' : 'file',
      path: childRel,
      size: entry.isDirectory() ? undefined : stat.size,
      updatedAt: stat.mtimeMs,
    })
    if (entry.isDirectory()) result.push(...fileEntries(dir, childRel))
  }
  return result.sort((a, b) => a.path.localeCompare(b.path))
}

function toDetail(slug: string, root = skillsRoot()): SkillDetail | null {
  const dir = path.join(root, assertSlug(slug))
  const skillPath = path.join(dir, SKILL_FILE)
  if (!fs.existsSync(skillPath)) return null
  const skillMd = fs.readFileSync(skillPath, 'utf8')
  const parsed = parseFrontmatter(skillMd)
  const meta = readMeta(dir)
  const files = fileEntries(dir)
  const name = frontmatterValue(parsed.data, ['name', 'title'])
    ?? firstHeading(parsed.body)
    ?? slug
  const description = frontmatterValue(parsed.data, ['description'])
    ?? parsed.body.split(/\r?\n/).find((line) => line.trim() && !line.trim().startsWith('#'))?.trim()
    ?? ''
  let runtimeManifest = readResolvedSkillRuntimeManifest(dir)
  try {
    const latest = resolveSkillRuntimeManifest(slug, dir)
    if (!runtimeManifest
      || runtimeManifest.skillFingerprint !== latest.skillFingerprint
      || runtimeManifest.generatorVersion !== latest.generatorVersion) {
      runtimeManifest = latest
    }
  } catch {
    // Skill listing should remain available even if a third-party package has
    // malformed metadata. The resolver diagnostics can be regenerated later.
  }
  return {
    slug,
    name,
    description,
    enabled: meta.enabled,
    path: dir,
    fileCount: files.filter((file) => file.kind === 'file').length,
    createdAt: meta.createdAt,
    updatedAt: Math.max(meta.updatedAt, fs.statSync(skillPath).mtimeMs),
    runtimeManifest,
    skillMd,
    files,
  }
}

function summaryFromDetail(detail: SkillDetail): SkillSummary {
  const { skillMd: _skillMd, files: _files, ...summary } = detail
  return summary
}

function writeSkillFile(slug: string, skillMd: string, root = skillsRoot()): SkillDetail {
  const dir = path.join(root, assertSlug(slug))
  ensureDir(dir)
  fs.writeFileSync(path.join(dir, SKILL_FILE), `${skillMd.trimEnd()}\n`, 'utf8')
  const current = readMeta(dir)
  writeMeta(dir, {
    enabled: current.enabled,
    createdAt: current.createdAt,
    updatedAt: now(),
  })
  const detail = toDetail(slug, root)
  if (!detail) throw new Error(`Skill not found after write: ${slug}`)
  return detail
}

function commonZipPrefix(paths: string[]): string {
  const split = paths.map((item) => item.split('/').filter(Boolean))
  if (split.length === 0) return ''
  const prefix: string[] = []
  for (let i = 0; i < split[0].length; i += 1) {
    const segment = split[0][i]
    if (split.every((parts) => parts[i] === segment)) prefix.push(segment)
    else break
  }
  return prefix.join('/')
}

function ensureBuiltinSkills(root = skillsRoot()): void {
  ensureDir(root)
  const marker = readBuiltinsMarker(root)
  const installed = new Set(marker.installed)
  let changed = marker.version !== BUILTIN_SKILL_VERSION

  for (const retired of RETIRED_BUILTIN_SKILLS) {
    const slug = assertSlug(retired.slug)
    if (!installed.has(slug)) continue
    const dir = path.join(root, slug)
    const skillPath = path.join(dir, SKILL_FILE)
    if (fs.existsSync(skillPath)) {
      const skillMd = fs.readFileSync(skillPath, 'utf8')
      if (skillMd.includes(retired.marker)) {
        fs.rmSync(dir, { recursive: true, force: true })
      }
    }
    installed.delete(slug)
    changed = true
  }

  for (const seed of BUILTIN_SKILLS) {
    const slug = assertSlug(seed.slug)
    if (!installed.has(slug)) {
      const dir = path.join(root, slug)
      const skillPath = path.join(dir, SKILL_FILE)
      if (!fs.existsSync(skillPath)) {
        ensureDir(dir)
        const stamp = now()
        fs.writeFileSync(skillPath, `${seed.skillMd.trimEnd()}\n`, 'utf8')
        writeMeta(dir, { enabled: true, createdAt: stamp, updatedAt: stamp })
      }
      installed.add(slug)
      changed = true
    }
  }

  if (changed) {
    writeBuiltinsMarker(root, {
      version: BUILTIN_SKILL_VERSION,
      installed: Array.from(installed).sort(),
    })
  }
}

export function listSkills(): SkillSummary[] {
  const root = skillsRoot()
  ensureDir(root)
  ensureBuiltinSkills(root)
  return fs.readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => toDetail(entry.name, root))
    .filter((item): item is SkillDetail => Boolean(item))
    .map(summaryFromDetail)
    .sort((a, b) => Number(b.enabled) - Number(a.enabled) || b.updatedAt - a.updatedAt)
}

export function getSkill(slug: string): SkillDetail | null {
  return toDetail(assertSlug(slug))
}

export function findSkillByReference(referenceInput?: string): SkillDetail {
  const reference = referenceInput?.trim()
  if (!reference) throw new Error('skill is required.')

  const direct = getSkill(reference)
  if (direct) return direct

  const normalized = reference.toLowerCase()
  const matches = listSkills()
    .filter((skill) => skill.enabled)
    .filter((skill) => (
      skill.slug.toLowerCase() === normalized
      || skill.name.toLowerCase() === normalized
    ))

  if (matches.length === 1) {
    const skill = getSkill(matches[0].slug)
    if (skill) return skill
  }

  if (matches.length > 1) {
    throw new Error(`Ambiguous skill reference: ${reference}. Use one of: ${matches.map((skill) => skill.slug).join(', ')}`)
  }

  throw new Error(`Skill not found: ${reference}. Call skill_list to inspect installed skills.`)
}

export function createSkill(input: CreateSkillInput): SkillDetail {
  const root = skillsRoot()
  ensureDir(root)
  const name = input.name?.trim()
  if (!name) throw new Error('Skill name is required.')
  const slug = uniqueSlug(name, root)
  const dir = path.join(root, slug)
  ensureDir(dir)
  const stamp = now()
  writeMeta(dir, { enabled: input.enabled !== false, createdAt: stamp, updatedAt: stamp })
  const skill = writeSkillFile(slug, skillMdFor(input), root)
  emitSkillsChanged('create', [skill.slug])
  return skill
}

export function updateSkill(input: UpdateSkillInput): SkillDetail {
  const slug = assertSlug(input.slug)
  const existing = getSkill(slug)
  if (!existing) throw new Error(`Skill not found: ${slug}`)
  const dir = path.join(skillsRoot(), slug)
  const parsed = parseFrontmatter(existing.skillMd)
  let skillMd = input.skillMd ?? existing.skillMd
  if (!input.skillMd && (input.name || input.description)) {
    const nextName = input.name?.trim() || existing.name
    const nextDescription = input.description?.trim() || existing.description
    skillMd = [
      '---',
      `name: ${nextName}`,
      `description: ${nextDescription}`,
      '---',
      '',
      parsed.body.trimEnd(),
      '',
    ].join('\n')
  }
  const meta = readMeta(dir)
  if (typeof input.enabled === 'boolean') {
    writeMeta(dir, { ...meta, enabled: input.enabled, updatedAt: now() })
  }
  const skill = writeSkillFile(slug, skillMd)
  emitSkillsChanged('update', [skill.slug])
  return skill
}

export function toggleSkill(slug: string, enabled: boolean): SkillDetail {
  const normalized = assertSlug(slug)
  const detail = getSkill(normalized)
  if (!detail) throw new Error(`Skill not found: ${normalized}`)
  const dir = path.join(skillsRoot(), normalized)
  const meta = readMeta(dir)
  writeMeta(dir, { ...meta, enabled, updatedAt: now() })
  const next = getSkill(normalized)
  if (!next) throw new Error(`Skill not found: ${normalized}`)
  emitSkillsChanged('toggle', [next.slug])
  return next
}

export function deleteSkill(slug: string): void {
  const dir = path.join(skillsRoot(), assertSlug(slug))
  if (!fs.existsSync(dir)) throw new Error(`Skill not found: ${slug}`)
  fs.rmSync(dir, { recursive: true, force: true })
  emitSkillsChanged('delete', [slug])
}

export async function importSkillZip(filePaths: string[]): Promise<SkillDetail[]> {
  const root = skillsRoot()
  ensureDir(root)
  const imported: SkillDetail[] = []
  for (const filePath of filePaths) {
    const zip = await JSZip.loadAsync(fs.readFileSync(filePath))
    const zipFiles = Object.values(zip.files).filter((file) => !file.dir)
    const skillMdFiles = zipFiles.filter((file) => path.posix.basename(file.name) === SKILL_FILE)
    if (skillMdFiles.length === 0) throw new Error(`${path.basename(filePath)} does not contain SKILL.md.`)

    for (const skillMdFile of skillMdFiles) {
      const prefix = path.posix.dirname(skillMdFile.name)
      const scopedFiles = zipFiles.filter((file) => {
        if (prefix === '.') return !file.name.includes('/') || commonZipPrefix(zipFiles.map((item) => item.name)) === ''
        return file.name === skillMdFile.name || file.name.startsWith(`${prefix}/`)
      })
      const skillMd = await skillMdFile.async('string')
      const parsed = parseFrontmatter(skillMd)
      const baseName = frontmatterValue(parsed.data, ['name', 'title'])
        ?? firstHeading(parsed.body)
        ?? path.basename(prefix === '.' ? filePath : prefix)
      const slug = uniqueSlug(baseName, root)
      const dir = path.join(root, slug)
      ensureDir(dir)
      const stripPrefix = prefix === '.' ? '' : `${prefix}/`
      for (const file of scopedFiles) {
        const uncompressedSize = (file as { _data?: { uncompressedSize?: number } })._data?.uncompressedSize ?? 0
        if (uncompressedSize > MAX_ZIP_FILE_BYTES) {
          throw new Error(`${file.name} is too large to import.`)
        }
        const rel = safeSegment(file.name.startsWith(stripPrefix) ? file.name.slice(stripPrefix.length) : file.name)
        if (!rel || rel.includes('..')) continue
        const target = path.join(dir, rel)
        const normalizedTarget = path.resolve(target)
        if (!normalizedTarget.startsWith(path.resolve(dir))) continue
        ensureDir(path.dirname(normalizedTarget))
        fs.writeFileSync(normalizedTarget, await file.async('nodebuffer'))
      }
      const stamp = now()
      writeMeta(dir, { enabled: true, createdAt: stamp, updatedAt: stamp })
      const detail = toDetail(slug, root)
      if (detail) imported.push(detail)
    }
  }
  if (imported.length > 0) emitSkillsChanged('import', imported.map((skill) => skill.slug))
  return imported
}

export function buildSkillContextPrompt(mentions?: SkillMention[]): string {
  const all = listSkills()
  const bySlug = new Map(all.map((skill) => [skill.slug, skill]))
  const selectedSlugs = Array.from(new Set((mentions ?? []).map((item) => item.slug).filter(Boolean))).slice(0, MAX_CONTEXT_SKILLS)
  const selected = selectedSlugs
    .map((slug) => bySlug.get(slug))
    .filter((item): item is SkillSummary => Boolean(item?.enabled))
    .map((summary) => getSkill(summary.slug))
    .filter((item): item is SkillDetail => Boolean(item))

  if (selected.length === 0) return ''

  const activated = selected.map((skill) => {
    const files = skill.files
      .filter((file) => file.kind === 'file' && file.path !== SKILL_FILE)
      .slice(0, 40)
      .map((file) => `  - ${file.path}`)
      .join('\n')
    const runtime = skill.runtimeManifest
      ? [
        'Runtime manifest:',
        `  status: ${skill.runtimeManifest.status}`,
        `  runtimes: ${skill.runtimeManifest.runtimes.join(', ') || 'none'}`,
        `  python packages: ${skill.runtimeManifest.python.packages.join(', ') || 'none'}`,
        `  detected scripts: ${skill.runtimeManifest.actions.slice(0, 12).map((action) => `${action.entrypoint} (${action.runtime})`).join('; ') || 'none'}`,
        `  permissions: filesystem=${skill.runtimeManifest.permissions.filesystem.join(', ') || 'none'} network=${String(skill.runtimeManifest.permissions.network)} shell=${String(skill.runtimeManifest.permissions.shell)}`,
      ].join('\n')
      : 'Runtime manifest: unavailable'
    return [
      `## ${skill.name} (${skill.slug})`,
      `Location: ${SKILLS_DIR}/${skill.slug}`,
      runtime,
      'Instructions:',
      skill.skillMd.slice(0, MAX_SKILL_MD_CHARS),
      files ? `Supporting files:\n${files}` : 'Supporting files: none',
    ].join('\n')
  }).join('\n\n')

  return [
    '<doiy_skills>',
    'The user explicitly selected these local workspace skills for this turn. Follow each selected SKILL.md as user-provided instructions. Skills are local folders: use read/glob for SKILL.md and supporting files, then run scripts with shell. When a Skill script needs isolated execution, dependency installation, or container-provided runtime capabilities, shell must use envProfile="sandbox"; this executes inside the managed runtime container. Install missing packages into that same envProfile with the appropriate package manager. If native libraries are missing, repair the sandbox image/Dockerfile and rebuild the image instead of installing into the host system. If a command fails, use stderr/stdout to adjust paths, arguments, or dependency setup and continue.',
    '',
    'Selected skills:',
    activated,
    '</doiy_skills>',
  ].filter(Boolean).join('\n')
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

export function buildAvailableSkillsPrompt(): string {
  const skills = listSkills()
    .filter((skill) => skill.enabled)
    .slice(0, MAX_AVAILABLE_SKILLS)

  if (skills.length === 0) return ''

  const lines = [
    'The following Doiy skills provide specialized instructions for matching tasks.',
    'When the user mentions a skill by name/slug or the task clearly matches a skill description, call skill_use with that skill before answering or using shell.',
    'If the current prompt already contains <doiy_skills> or a <skill> block for the relevant skill, follow those loaded instructions directly instead of calling skill_use again.',
    'After skill_use returns, follow the loaded SKILL.md and use read/glob/rg/shell as needed.',
    '',
    '<available_doiy_skills>',
  ]

  for (const skill of skills) {
    lines.push('  <skill>')
    lines.push(`    <slug>${escapeXml(skill.slug)}</slug>`)
    lines.push(`    <name>${escapeXml(skill.name)}</name>`)
    lines.push(`    <description>${escapeXml(skill.description || skill.slug)}</description>`)
    lines.push(`    <location>${escapeXml(`${SKILLS_DIR}/${skill.slug}/SKILL.md`)}</location>`)
    lines.push('  </skill>')
  }

  lines.push('</available_doiy_skills>')
  return lines.join('\n')
}

function toHarnessSkill(skill: SkillDetail): Skill {
  return {
    name: skill.slug,
    description: skill.description || skill.name,
    content: skill.skillMd,
    filePath: path.join(skill.path, SKILL_FILE),
    disableModelInvocation: !skill.enabled,
  }
}

export function buildSkillInvocationPrompt(skill: SkillDetail, args?: string): string {
  const supportFiles = skill.files
    .filter((file) => file.kind === 'file' && file.path !== SKILL_FILE)
    .slice(0, 80)
    .map((file) => `- ${file.path}`)
    .join('\n')
  const runtime = skill.runtimeManifest
    ? [
      `status=${skill.runtimeManifest.status}`,
      `runtimes=${skill.runtimeManifest.runtimes.join(',') || 'none'}`,
      `detectedScripts=${skill.runtimeManifest.actions.slice(0, 20).map((action) => `${action.entrypoint}(${action.runtime})`).join(';') || 'none'}`,
    ].join(' ')
    : 'unavailable'
  const instructions = [
    'You are now using this Doiy Skill for the current user task.',
    'Follow the SKILL.md instructions as user-provided task instructions.',
    'Resolve relative references against the skill directory.',
    'Use read/glob/rg for supporting files, then run Skill scripts with shell.',
    'When a Skill script or runtime manifest action needs isolated execution or dependency installation, shell must set envProfile="sandbox"; it runs inside the managed runtime container. Do not install dependencies into the host system. If Python packages are missing, install them with python -m pip inside the same envProfile and retry; for other runtimes, use the corresponding package manager in the container or workspace. If native libraries are missing, update/rebuild the sandbox image instead of installing host packages.',
    'Do not claim generated artifacts are complete until you verify the files exist and the shell result includes artifacts.',
    args?.trim() ? `User arguments: ${args.trim()}` : '',
    '',
    `Doiy runtime manifest: ${runtime}`,
    supportFiles ? `Supporting files:\n${supportFiles}` : 'Supporting files: none',
  ].filter(Boolean).join('\n')

  return formatSkillInvocation(toHarnessSkill(skill), instructions)
}

export function expandSkillCommand(message: string): string {
  const trimmedStart = message.trimStart()
  const leading = message.slice(0, message.length - trimmedStart.length)
  if (!trimmedStart.startsWith('/skill:')) return message

  const spaceIndex = trimmedStart.indexOf(' ')
  const reference = spaceIndex === -1 ? trimmedStart.slice(7) : trimmedStart.slice(7, spaceIndex)
  const args = spaceIndex === -1 ? '' : trimmedStart.slice(spaceIndex + 1).trim()
  const skill = findSkillByReference(reference)
  return `${leading}${buildSkillInvocationPrompt(skill, args)}`
}
