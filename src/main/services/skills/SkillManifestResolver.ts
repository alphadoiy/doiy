import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import type {
  SkillResolvedRuntimeManifest,
  SkillRuntimeAction,
  SkillRuntimeManifestStatus,
  SkillRuntimePermission,
} from '@/shared/ipc'
import type { PythonCapabilityPackId } from '@/shared/ipc'

export const RESOLVED_MANIFEST_FILE = '.doiy-resolved-manifest.json'
export const REVIEW_FILE = '.doiy-skill-review.json'

const GENERATOR_VERSION = 'single-python-sandbox-v1'
const AUTHOR_MANIFEST_FILES = ['skill.manifest.json', 'doiy.skill.json', '.doiy-skill.manifest.json']
const MAX_SCAN_BYTES = 256_000

const PY_IMPORT_TO_PACKAGE: Record<string, string> = {
  bs4: 'beautifulsoup4',
  cv2: 'opencv-python',
  fitz: 'pymupdf',
  PIL: 'pillow',
  pptx: 'python-pptx',
}

const PY_STDLIB_IMPORTS = new Set([
  '__future__', 'argparse', 'ast', 'base64', 'builtins', 'collections', 'contextlib', 'csv',
  'dataclasses', 'datetime', 'decimal', 'enum', 'functools', 'glob', 'hashlib', 'html',
  'importlib', 'io', 'itertools', 'json', 'logging', 'math', 'multiprocessing', 'os',
  'pathlib', 'platform', 're', 'shutil', 'sqlite3', 'statistics', 'string', 'subprocess',
  'sys', 'tempfile', 'textwrap', 'threading', 'time', 'traceback', 'typing', 'unittest',
  'urllib', 'uuid', 'warnings', 'xml', 'zipfile',
])

type FileSnapshot = {
  rel: string
  abs: string
  text?: string
}

type AuthorManifest = {
  runtime?: {
    profile?: string
    profiles?: string[]
  }
  python?: {
    requirements?: string | string[]
    packages?: string[]
  }
  actions?: Record<string, {
    label?: string
    command?: string
    script?: string
    outputs?: string[]
  }>
  permissions?: Partial<SkillRuntimePermission>
}

function isTextLike(rel: string): boolean {
  return /\.(md|txt|json|ya?ml|toml|py|js|ts|tsx|jsx|sh|html|css|xml|csv)$/i.test(rel)
}

function walkFiles(dir: string, base = dir): FileSnapshot[] {
  const entries = fs.readdirSync(dir, { withFileTypes: true })
  const files: FileSnapshot[] = []
  for (const entry of entries) {
    if (entry.name === RESOLVED_MANIFEST_FILE) continue
    if (entry.name === REVIEW_FILE) continue
    const abs = path.join(dir, entry.name)
    const rel = path.relative(base, abs).replace(/\\/g, '/')
    if (entry.isDirectory()) {
      if (entry.name === '.git' || entry.name === 'node_modules' || entry.name === '__pycache__') continue
      files.push(...walkFiles(abs, base))
      continue
    }
    const stat = fs.statSync(abs)
    if (!stat.isFile()) continue
    const file: FileSnapshot = { rel, abs }
    if (stat.size <= MAX_SCAN_BYTES && isTextLike(rel)) {
      try {
        file.text = fs.readFileSync(abs, 'utf8')
      } catch {
        // Binary or unreadable files are still part of the fingerprint.
      }
    }
    files.push(file)
  }
  return files.sort((a, b) => a.rel.localeCompare(b.rel))
}

function hashSkill(files: FileSnapshot[]): string {
  const hash = createHash('sha256')
  for (const file of files) {
    hash.update(file.rel)
    hash.update('\0')
    try {
      hash.update(fs.readFileSync(file.abs))
    } catch {
      hash.update('unreadable')
    }
    hash.update('\0')
  }
  return `sha256:${hash.digest('hex')}`
}

function uniqueSorted(values: Iterable<string>): string[] {
  return Array.from(new Set(Array.from(values).map((item) => item.trim()).filter(Boolean))).sort((a, b) => a.localeCompare(b))
}

function parseAuthorManifest(skillDir: string): AuthorManifest | null {
  for (const file of AUTHOR_MANIFEST_FILES) {
    const manifestPath = path.join(skillDir, file)
    if (!fs.existsSync(manifestPath)) continue
    try {
      return JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as AuthorManifest
    } catch {
      return null
    }
  }
  return null
}

function parseRequirements(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+#.*$/, '').trim())
    .filter((line) => line && !line.startsWith('#') && !line.startsWith('-'))
    .map((line) => {
      const versionMarkerIndex = line.search(/[<>=!~;]/)
      const extrasIndex = line.indexOf('[')
      const splitIndex = [versionMarkerIndex, extrasIndex]
        .filter((index) => index >= 0)
        .sort((a, b) => a - b)[0]
      return (splitIndex === undefined ? line : line.slice(0, splitIndex)).trim()
    })
    .filter(Boolean)
}

function detectPythonImports(files: FileSnapshot[]): string[] {
  const imports: string[] = []
  for (const file of files) {
    if (!file.rel.endsWith('.py') || !file.text) continue
    for (const match of file.text.matchAll(/^\s*(?:from\s+([A-Za-z_][\w.]*)\s+import|import\s+([A-Za-z_][\w.]*))/gm)) {
      const name = (match[1] || match[2] || '').split('.')[0]
      if (name) imports.push(name)
    }
  }
  return uniqueSorted(imports)
}

function packageForImport(name: string, localModules: Set<string>): string | null {
  if (PY_STDLIB_IMPORTS.has(name)) return null
  if (localModules.has(name)) return null
  if (PY_IMPORT_TO_PACKAGE[name]) return PY_IMPORT_TO_PACKAGE[name]
  if (/^[a-z][a-z0-9_-]*$/i.test(name)) return name
  return null
}

function detectNodePackages(files: FileSnapshot[]): { packageFiles: string[]; packages: string[] } {
  const packageFiles: string[] = []
  const packages: string[] = []
  for (const file of files) {
    if (!file.rel.endsWith('package.json') || !file.text) continue
    packageFiles.push(file.rel)
    try {
      const parsed = JSON.parse(file.text) as { dependencies?: Record<string, string>; devDependencies?: Record<string, string> }
      packages.push(...Object.keys(parsed.dependencies ?? {}), ...Object.keys(parsed.devDependencies ?? {}))
    } catch {
      // Keep the file signal even if the package.json is malformed.
    }
  }
  return { packageFiles: uniqueSorted(packageFiles), packages: uniqueSorted(packages) }
}

function normalizeAuthorEntrypoint(action: NonNullable<AuthorManifest['actions']>[string]): {
  entrypoint: string
  runtime: SkillRuntimeAction['runtime']
} | null {
  if (action.script) {
    const runtime = action.script.endsWith('.py')
      ? 'python'
      : /\.(?:js|mjs|cjs)$/i.test(action.script) ? 'node' : 'shell'
    return { entrypoint: action.script, runtime }
  }
  const match = action.command?.trim().match(/^(python(?:3)?|node)\s+([^\s]+)$/)
  if (!match) return null
  return {
    runtime: match[1].startsWith('python') ? 'python' : 'node',
    entrypoint: match[2],
  }
}

function detectActions(files: FileSnapshot[], authorManifest: AuthorManifest | null): {
  actions: SkillRuntimeAction[]
  diagnostics: string[]
} {
  const actions: SkillRuntimeAction[] = []
  const diagnostics: string[] = []
  if (authorManifest?.actions) {
    for (const [id, action] of Object.entries(authorManifest.actions)) {
      const normalized = normalizeAuthorEntrypoint(action)
      if (!normalized) {
        diagnostics.push(`Author action "${id}" must declare script or use a command shaped like "python <script>" or "node <script>".`)
        continue
      }
      actions.push({
        id,
        label: action.label ?? id,
        runtime: normalized.runtime,
        entrypoint: normalized.entrypoint,
        outputs: action.outputs ?? [],
        source: 'author',
      })
    }
  }

  for (const file of files) {
    if (!/\.(py|js|mjs|cjs|sh)$/i.test(file.rel)) continue
    if (/^(?:assets\/templates|scripts\/tests?|tests?)\//i.test(file.rel)) continue
    if (file.rel.endsWith('.py') && !/(?:__name__\s*==\s*["']__main__["']|argparse\.ArgumentParser\s*\()/m.test(file.text ?? '')) continue
    const name = file.rel.replace(/[^\w]+/g, '_').replace(/^_+|_+$/g, '')
    actions.push({
      id: `run_${name}`,
      label: file.rel,
      runtime: file.rel.endsWith('.py') ? 'python' : file.rel.endsWith('.sh') ? 'shell' : 'node',
      entrypoint: file.rel,
      outputs: [],
      source: 'detected',
    })
  }
  return { actions: actions.slice(0, 80), diagnostics }
}

function detectOutputs(files: FileSnapshot[]): string[] {
  const outputs: string[] = []
  for (const file of files) {
    const ext = path.extname(file.rel).replace('.', '').toLowerCase()
    if (['pdf', 'pptx', 'html', 'png', 'jpg', 'jpeg', 'webp', 'csv', 'xlsx', 'json', 'md', 'mp3', 'mp4'].includes(ext)) {
      outputs.push(ext)
    }
    if (file.text) {
      for (const match of file.text.matchAll(/\.(pdf|pptx|html|png|jpg|jpeg|webp|csv|xlsx|mp3|mp4)\b/gi)) {
        outputs.push(match[1].toLowerCase())
      }
    }
  }
  return uniqueSorted(outputs)
}

function mergePermissions(authorManifest: AuthorManifest | null, hasScripts: boolean): SkillRuntimePermission {
  const defaults: SkillRuntimePermission = {
    filesystem: hasScripts ? ['skill', 'artifacts', 'temp'] : ['skill'],
    network: false,
    shell: hasScripts ? 'ask' : false,
    secrets: [],
  }
  const filesystem = authorManifest?.permissions?.filesystem
  const allowedFilesystem = new Set<SkillRuntimePermission['filesystem'][number]>([
    'skill',
    'workspace-read',
    'workspace-write',
    'artifacts',
    'temp',
  ])
  const normalizedFilesystem: SkillRuntimePermission['filesystem'] = Array.isArray(filesystem)
    ? Array.from(new Set(filesystem.filter((zone): zone is SkillRuntimePermission['filesystem'][number] => (
      typeof zone === 'string' && allowedFilesystem.has(zone as SkillRuntimePermission['filesystem'][number])
    )))).sort((a, b) => a.localeCompare(b))
    : defaults.filesystem
  const network = authorManifest?.permissions?.network
  const shell = authorManifest?.permissions?.shell
  const secrets = authorManifest?.permissions?.secrets
  return {
    filesystem: normalizedFilesystem.length > 0 ? normalizedFilesystem : defaults.filesystem,
    network: network === true || network === false || network === 'ask' ? network : defaults.network,
    shell: shell === true || shell === false || shell === 'ask' ? shell : defaults.shell,
    secrets: Array.isArray(secrets) ? uniqueSorted(secrets.filter((secret): secret is string => typeof secret === 'string')) : defaults.secrets,
  }
}

function detectCapabilityPacks(input: {
  imports: string[]
  packages: string[]
  fileNames: string[]
  outputs: string[]
}): PythonCapabilityPackId[] {
  const signals = new Set([...input.imports, ...input.packages, ...input.outputs, ...input.fileNames])
  const packs: PythonCapabilityPackId[] = []
  if ([...signals].some((value) => /(?:weasyprint|pypdf|pptx|fitz|pymupdf|\.pdf$|\.pptx$|^pdf$|^pptx$)/i.test(value))) {
    packs.push('document-rendering')
  }
  if ([...signals].some((value) => /(?:playwright|selenium)/i.test(value))) {
    packs.push('browser-automation')
  }
  if ([...signals].some((value) => /(?:PIL|pillow|cv2|opencv|\.mp[34]$|^mp[34]$)/i.test(value))) {
    packs.push('media-processing')
  }
  return packs
}

function statusFor(input: { hasScripts: boolean }): SkillRuntimeManifestStatus {
  if (!input.hasScripts) return 'instruction-only'
  return 'ready'
}

export function resolveSkillRuntimeManifest(slug: string, skillDir: string): SkillResolvedRuntimeManifest {
  const files = walkFiles(skillDir)
  const authorManifest = parseAuthorManifest(skillDir)
  const pythonFiles = files.filter((file) => file.rel.endsWith('.py'))
  const localPythonModules = new Set(pythonFiles.map((file) => path.basename(file.rel, '.py')))
  const imports = detectPythonImports(files)
  const requirementsFiles = files
    .filter((file) => /(^|\/)requirements[^/]*\.txt$/i.test(file.rel))
    .map((file) => file.rel)
  const requirementPackages = files
    .filter((file) => requirementsFiles.includes(file.rel) && file.text)
    .flatMap((file) => parseRequirements(file.text ?? ''))
  const authorRequirements = Array.isArray(authorManifest?.python?.requirements)
    ? authorManifest?.python?.requirements ?? []
    : authorManifest?.python?.requirements ? [authorManifest.python.requirements] : []
  const packages = uniqueSorted([
    ...imports.map((item) => packageForImport(item, localPythonModules)).filter((item): item is string => Boolean(item)),
    ...requirementPackages,
    ...(authorManifest?.python?.packages ?? []),
  ])
  const node = detectNodePackages(files)
  const outputs = detectOutputs(files)
  const detectedActions = detectActions(files, authorManifest)
  const actions = detectedActions.actions
  const diagnostics: string[] = [...detectedActions.diagnostics]
  if (authorRequirements.some((file) => !requirementsFiles.includes(file))) {
    diagnostics.push('Author manifest references requirements files that were not found.')
  }
  if (files.some((file) => file.text && /\b(subprocess|os\.system|child_process|execSync|spawnSync)\b/.test(file.text))) {
    diagnostics.push('Scripts invoke subprocess or shell commands; inspect the command path before running through shell.')
  }
  if (files.some((file) => file.text && /\b(requests|httpx|urllib\.request|fetch\(|axios)\b/.test(file.text))) {
    diagnostics.push('Potential network access detected in bundled scripts.')
  }

  const capabilityPacks = detectCapabilityPacks({
    imports,
    packages,
    fileNames: files.map((file) => file.rel),
    outputs,
  })
  const hasScripts = pythonFiles.length > 0 || files.some((file) => /\.(js|mjs|cjs|sh)$/i.test(file.rel))
  const skillFingerprint = hashSkill(files)

  const manifest: SkillResolvedRuntimeManifest = {
    schemaVersion: 1,
    slug,
    generatedAt: Date.now(),
    generatorVersion: GENERATOR_VERSION,
    skillFingerprint,
    status: statusFor({ hasScripts }),
    capabilityPacks,
    runtimes: uniqueSorted([
      pythonFiles.length > 0 ? 'python' : '',
      node.packageFiles.length > 0 || files.some((file) => /\.(js|mjs|cjs)$/i.test(file.rel)) ? 'node' : '',
      files.some((file) => file.rel.endsWith('.sh')) ? 'shell' : '',
    ]) as Array<'python' | 'node' | 'shell'>,
    python: {
      imports,
      packages,
      missingPackages: [],
      requirementsFiles,
      optionalPackages: [],
      nativeHints: [],
    },
    node,
    actions,
    permissions: mergePermissions(authorManifest, hasScripts),
    outputs,
    diagnostics,
  }
  return manifest
}

export function writeResolvedSkillRuntimeManifest(slug: string, skillDir: string): SkillResolvedRuntimeManifest {
  const manifest = resolveSkillRuntimeManifest(slug, skillDir)
  fs.writeFileSync(path.join(skillDir, RESOLVED_MANIFEST_FILE), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8')
  return manifest
}

export function readResolvedSkillRuntimeManifest(skillDir: string): SkillResolvedRuntimeManifest | undefined {
  const manifestPath = path.join(skillDir, RESOLVED_MANIFEST_FILE)
  if (!fs.existsSync(manifestPath)) return undefined
  try {
    return JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as SkillResolvedRuntimeManifest
  } catch {
    return undefined
  }
}
