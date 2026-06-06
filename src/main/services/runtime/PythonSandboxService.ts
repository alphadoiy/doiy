import { execFile } from 'node:child_process'
import { createHash, randomUUID, verify } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import { promisify } from 'node:util'
import JSZip from 'jszip'
import type {
  PythonCapabilityPack,
  PythonCapabilityPackId,
  PythonSandboxChangedPayload,
  PythonSandboxClearInput,
  PythonSandboxInstallPreview,
  PythonSandboxMutationInput,
  PythonSandboxOperation,
  PythonSandboxPackage,
  PythonSandboxSnapshot,
  PythonSandboxStorageItem,
} from '@/shared/ipc'
import type { BundledPythonManager } from './BundledPythonManager'
import { resolveVenvPython } from './paths'

const execFileAsync = promisify(execFile)
const LEDGER_FILE = 'sandbox-ledger.json'

type SandboxLedger = {
  schemaVersion: 1
  userPackages: string[]
  capabilityPacks: PythonCapabilityPackId[]
}

type InspectItem = {
  metadata: { name: string; version: string; summary?: string; requires_dist?: string[] }
  metadata_location?: string
  requested?: boolean
}

type InspectReport = { version: string; installed: InspectItem[] }

type PackDefinition = Omit<PythonCapabilityPack, 'installed' | 'diskBytes' | 'signatureStatus'> & {
  assetName: string
}

type PackAssetManifest = {
  archiveUrl: string
  sha256: string
  signature: string
  provenanceUrl: string
  bytes?: number
}

const PACKS: PackDefinition[] = [
  {
    id: 'document-rendering',
    label: 'PDF 与文档',
    description: 'HTML/PDF 渲染、PDF 检查和 PPTX 生成。',
    version: '1',
    packages: ['weasyprint', 'pypdf', 'python-pptx', 'pymupdf'],
    nativeHints: ['cairo', 'pango', 'fontconfig'],
    assetName: 'document-rendering',
  },
  {
    id: 'browser-automation',
    label: '浏览器自动化',
    description: 'Playwright 浏览器控制、页面检查和截图。',
    version: '1',
    packages: ['playwright'],
    nativeHints: ['chromium'],
    assetName: 'browser-automation',
  },
  {
    id: 'media-processing',
    label: '媒体处理',
    description: '图像、音频与视频转换。',
    version: '1',
    packages: ['pillow', 'opencv-python'],
    nativeHints: ['ffmpeg'],
    assetName: 'media-processing',
  },
]

const DEFAULT_LEDGER: SandboxLedger = {
  schemaVersion: 1,
  userPackages: [],
  capabilityPacks: [],
}

function normalizePackageName(value: string): string {
  return value.trim().toLowerCase().replace(/[-_.]+/g, '-')
}

export function assertAllowedPackageSpec(spec: string): string {
  const value = spec.trim()
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*(?:\[[A-Za-z0-9,._-]+\])?(?:\s*(?:===|==|~=|!=|<=|>=|<|>)\s*[A-Za-z0-9.*+!_-]+(?:\s*,\s*(?:===|==|~=|!=|<=|>=|<|>)\s*[A-Za-z0-9.*+!_-]+)*)?$/.test(value)) {
    throw new Error(`Unsupported Python package spec: ${spec}`)
  }
  return value
}

function packageNameFromSpec(spec: string): string {
  const versionMarkerIndex = spec.search(/[<>=!~;]/)
  const extrasIndex = spec.indexOf('[')
  const splitIndex = [versionMarkerIndex, extrasIndex]
    .filter((index) => index >= 0)
    .sort((a, b) => a - b)[0]
  return normalizePackageName(splitIndex === undefined ? spec : spec.slice(0, splitIndex))
}

async function fileExists(filePath: string): Promise<boolean> {
  try {
    await fs.access(filePath)
    return true
  } catch {
    return false
  }
}

async function directorySize(root: string): Promise<number> {
  let total = 0
  try {
    for (const entry of await fs.readdir(root, { withFileTypes: true })) {
      const fullPath = path.join(root, entry.name)
      if (entry.isDirectory()) total += await directorySize(fullPath)
      else if (entry.isFile()) total += (await fs.stat(fullPath)).size
    }
  } catch {
    return total
  }
  return total
}

function unique(values: string[]): string[] {
  return [...new Set(values.map((value) => value.trim()).filter(Boolean))].sort()
}

export class PythonSandboxService {
  private readonly subscribers = new Set<(payload: PythonSandboxChangedPayload) => void>()
  private operation?: PythonSandboxOperation
  private lastError?: string

  constructor(
    private readonly runtimeStateRoot: string,
    private readonly resourcesRoot: string,
    private readonly bundledPython: BundledPythonManager,
    private readonly baseRequirementsPath: string,
    private readonly runExclusive: <T>(operation: () => Promise<T>) => Promise<T> = (operation) => operation(),
  ) {}

  private get venvRoot(): string {
    return path.join(this.runtimeStateRoot, 'venvs')
  }

  private get activeVenv(): string {
    return path.join(this.venvRoot, 'default')
  }

  private get ledgerPath(): string {
    return path.join(this.runtimeStateRoot, LEDGER_FILE)
  }

  private get capabilityPacksRoot(): string {
    return path.join(this.runtimeStateRoot, 'capability-packs')
  }

  private get downloadsRoot(): string {
    return path.join(this.runtimeStateRoot, 'downloads')
  }

  subscribe(listener: (payload: PythonSandboxChangedPayload) => void): () => void {
    this.subscribers.add(listener)
    return () => this.subscribers.delete(listener)
  }

  private async publish(): Promise<PythonSandboxSnapshot> {
    const snapshot = await this.snapshot()
    for (const listener of this.subscribers) listener({ snapshot })
    return snapshot
  }

  private async readLedger(): Promise<SandboxLedger> {
    try {
      const parsed = JSON.parse(await fs.readFile(this.ledgerPath, 'utf8')) as SandboxLedger
      return {
        schemaVersion: 1,
        userPackages: unique(parsed.userPackages ?? []).map(assertAllowedPackageSpec),
        capabilityPacks: [...new Set(parsed.capabilityPacks ?? [])],
      }
    } catch {
      return { ...DEFAULT_LEDGER }
    }
  }

  private async writeLedger(ledger: SandboxLedger): Promise<void> {
    await fs.mkdir(this.runtimeStateRoot, { recursive: true })
    await fs.writeFile(this.ledgerPath, `${JSON.stringify(ledger, null, 2)}\n`, 'utf8')
  }

  private env(): NodeJS.ProcessEnv {
    const cacheRoot = path.join(this.runtimeStateRoot, 'cache')
    const temp = path.join(this.runtimeStateRoot, 'tmp')
    return {
      ...process.env,
      PIP_CACHE_DIR: path.join(cacheRoot, 'pip'),
      PIP_CONFIG_FILE: '/dev/null',
      PIP_DISABLE_PIP_VERSION_CHECK: '1',
      PIP_NO_INPUT: '1',
      PYTHONNOUSERSITE: '1',
      PYTHONPYCACHEPREFIX: path.join(cacheRoot, 'pycache'),
      TMPDIR: temp,
      TEMP: temp,
      TMP: temp,
    }
  }

  private async inspect(venvPath = this.activeVenv): Promise<InspectReport> {
    const python = resolveVenvPython(venvPath)
    if (!await fileExists(python)) return { version: '1', installed: [] }
    const { stdout } = await execFileAsync(python, ['-m', 'pip', 'inspect', '--local'], {
      env: this.env(),
      maxBuffer: 16 * 1024 * 1024,
    })
    return JSON.parse(stdout) as InspectReport
  }

  private async basePackageNames(): Promise<Set<string>> {
    try {
      const text = await fs.readFile(this.baseRequirementsPath, 'utf8')
      return new Set(text.split(/\r?\n/).map((line) => line.replace(/\s+#.*$/, '').trim())
        .filter((line) => line && !line.startsWith('-'))
        .map(packageNameFromSpec))
    } catch {
      return new Set()
    }
  }

  async missingPackages(packages: string[]): Promise<string[]> {
    const installed = new Set((await this.inspect()).installed.map((item) => normalizePackageName(item.metadata.name)))
    return unique(packages.map(assertAllowedPackageSpec))
      .filter((spec) => !installed.has(packageNameFromSpec(spec)))
  }

  async executionEnvironment(): Promise<Record<string, string>> {
    const ledger = await this.readLedger()
    const venvPython = resolveVenvPython(this.activeVenv)
    if (!await fileExists(venvPython)) throw new Error('Python sandbox is not provisioned.')
    const venvBin = path.dirname(venvPython)
    const roots = ledger.capabilityPacks.map((id) => this.packRoot(id))
    const bins = roots.map((root) => path.join(root, 'bin'))
    const libs = roots.map((root) => path.join(root, 'lib'))
    const env: Record<string, string> = {
      PATH: [venvBin, ...bins, process.env.PATH].filter(Boolean).join(path.delimiter),
      VIRTUAL_ENV: this.activeVenv,
    }
    if (process.platform === 'darwin') {
      env.DYLD_FALLBACK_LIBRARY_PATH = [...libs, process.env.DYLD_FALLBACK_LIBRARY_PATH].filter(Boolean).join(path.delimiter)
    }
    if (ledger.capabilityPacks.includes('browser-automation')) {
      env.PLAYWRIGHT_BROWSERS_PATH = path.join(this.packRoot('browser-automation'), 'browsers')
    }
    if (ledger.capabilityPacks.includes('document-rendering')) {
      env.FONTCONFIG_PATH = path.join(this.packRoot('document-rendering'), 'etc', 'fonts')
    }
    return env
  }

  async previewInstall(packages: string[], allowNetwork: boolean): Promise<PythonSandboxInstallPreview> {
    const requested = unique(packages.map(assertAllowedPackageSpec))
    const python = resolveVenvPython(this.activeVenv)
    if (!await fileExists(python)) throw new Error('Python sandbox is not provisioned.')
    const offline = ['--no-index', '--find-links', this.bundledPython.getWheelhousePath()]
    const run = async (source: 'offline' | 'network') => {
      const args = ['-m', 'pip', 'install', '--dry-run', '--report', '-', '--quiet']
      if (source === 'offline') args.push(...offline)
      args.push(...requested)
      const { stdout } = await execFileAsync(python, args, { env: this.env(), maxBuffer: 16 * 1024 * 1024 })
      const report = JSON.parse(stdout) as { install?: Array<{ metadata: { name: string; version: string }; requested: boolean; download_info?: { url?: string } }> }
      return {
        requested,
        source,
        installs: (report.install ?? []).map((item) => ({
          name: item.metadata.name,
          version: item.metadata.version,
          requested: item.requested,
          downloadUrl: item.download_info?.url,
        })),
      } satisfies PythonSandboxInstallPreview
    }
    try {
      return await run('offline')
    } catch (error) {
      if (!allowNetwork) throw error
      return run('network')
    }
  }

  private pack(id: PythonCapabilityPackId): PackDefinition {
    const pack = PACKS.find((item) => item.id === id)
    if (!pack) throw new Error(`Unknown Python capability pack: ${id}`)
    return pack
  }

  private packRoot(id: PythonCapabilityPackId): string {
    return path.join(this.capabilityPacksRoot, id)
  }

  private async downloadCapabilityPack(id: PythonCapabilityPackId): Promise<void> {
    const pack = this.pack(id)
    const baseUrl = process.env.DOIY_CAPABILITY_PACK_BASE_URL
    const publicKey = process.env.DOIY_CAPABILITY_PACK_PUBLIC_KEY
    if (!baseUrl || !publicKey) {
      throw new Error('Capability pack distribution is not configured. Set DOIY_CAPABILITY_PACK_BASE_URL and DOIY_CAPABILITY_PACK_PUBLIC_KEY.')
    }
    const manifestUrl = `${baseUrl.replace(/\/$/, '')}/${pack.assetName}-darwin-${process.arch}.manifest.json`
    const manifestResponse = await fetch(manifestUrl)
    if (!manifestResponse.ok) throw new Error(`Capability pack manifest download failed: ${manifestResponse.status}`)
    const manifest = await manifestResponse.json() as PackAssetManifest
    if (!manifest.provenanceUrl) throw new Error('Capability pack provenance is missing.')
    const archiveResponse = await fetch(manifest.archiveUrl)
    if (!archiveResponse.ok) throw new Error(`Capability pack archive download failed: ${archiveResponse.status}`)
    const bytes = Buffer.from(await archiveResponse.arrayBuffer())
    const digest = createHash('sha256').update(bytes).digest('hex')
    if (digest !== manifest.sha256) throw new Error('Capability pack SHA-256 verification failed.')
    if (!verify(null, Buffer.from(digest), publicKey, Buffer.from(manifest.signature, 'base64'))) {
      throw new Error('Capability pack signature verification failed.')
    }
    const archivePath = path.join(this.downloadsRoot, `${id}-${digest}.zip`)
    await fs.mkdir(this.downloadsRoot, { recursive: true })
    await fs.writeFile(archivePath, bytes)
    const root = this.packRoot(id)
    const staging = `${root}.staging-${randomUUID()}`
    await fs.mkdir(staging, { recursive: true })
    const zip = await JSZip.loadAsync(bytes)
    for (const entry of Object.values(zip.files)) {
      if (entry.dir) continue
      const output = path.resolve(staging, entry.name)
      if (!output.startsWith(`${path.resolve(staging)}${path.sep}`)) throw new Error(`Unsafe capability pack path: ${entry.name}`)
      await fs.mkdir(path.dirname(output), { recursive: true })
      const unixPermissions = typeof entry.unixPermissions === 'number' ? entry.unixPermissions : undefined
      const fileType = unixPermissions ? unixPermissions & 0o170000 : 0
      if (fileType === 0o120000) {
        await fs.symlink(await entry.async('string'), output)
        continue
      }
      await fs.writeFile(output, await entry.async('nodebuffer'))
      if (unixPermissions) await fs.chmod(output, unixPermissions & 0o777)
    }
    await fs.rm(root, { recursive: true, force: true })
    await fs.rename(staging, root)
    await fs.writeFile(path.join(root, '.verified.json'), `${JSON.stringify({ digest, manifestUrl, provenanceUrl: manifest.provenanceUrl }, null, 2)}\n`)
  }

  private async rebuild(ledger: SandboxLedger, allowNetwork: boolean): Promise<void> {
    const staging = path.join(this.venvRoot, `.staging-${randomUUID()}`)
    const backup = path.join(this.venvRoot, `.backup-${randomUUID()}`)
    const bootstrap = this.bundledPython.getExecutablePath()
    await fs.mkdir(this.venvRoot, { recursive: true })
    await execFileAsync(bootstrap, ['-m', 'venv', staging], { env: this.env(), timeout: 120_000 })
    const python = resolveVenvPython(staging)
    const packRoots = ledger.capabilityPacks.map((id) => path.join(this.packRoot(id), 'wheels'))
    const roots = [this.bundledPython.getWheelhousePath(), ...packRoots]
    const install = async (network: boolean) => {
      const args = ['-m', 'pip', 'install', '--upgrade']
      if (!network) args.push('--no-index')
      for (const root of roots) args.push('--find-links', root)
      args.push('--only-binary', ':all:', '-r', this.baseRequirementsPath)
      args.push(...ledger.userPackages)
      for (const id of ledger.capabilityPacks) args.push(...this.pack(id).packages)
      await execFileAsync(python, args, { env: this.env(), timeout: 300_000, maxBuffer: 16 * 1024 * 1024 })
    }
    try {
      await install(false)
    } catch (error) {
      if (!allowNetwork) {
        await fs.rm(staging, { recursive: true, force: true })
        throw error
      }
      await fs.rm(staging, { recursive: true, force: true })
      await execFileAsync(bootstrap, ['-m', 'venv', staging], { env: this.env(), timeout: 120_000 })
      await install(true)
    }
    await execFileAsync(resolveVenvPython(staging), ['-m', 'pip', 'check'], { env: this.env(), timeout: 120_000 })
    await execFileAsync(resolveVenvPython(staging), ['-c', 'import trafilatura; print("ok")'], { env: this.env(), timeout: 30_000 })
    if (await fileExists(this.activeVenv)) await fs.rename(this.activeVenv, backup)
    try {
      await fs.rename(staging, this.activeVenv)
      await this.writeLedger(ledger)
      await fs.rm(backup, { recursive: true, force: true })
    } catch (error) {
      if (await fileExists(backup)) await fs.rename(backup, this.activeVenv)
      throw error
    }
  }

  async mutate(input: PythonSandboxMutationInput): Promise<PythonSandboxSnapshot> {
    if (this.operation) throw new Error('A Python sandbox operation is already running.')
    this.operation = { kind: input.kind, label: input.kind, startedAt: Date.now() }
    this.lastError = undefined
    await this.publish()
    try {
      const ledger = await this.readLedger()
      if (input.kind === 'install') ledger.userPackages = unique([...ledger.userPackages, ...input.packages.map(assertAllowedPackageSpec)])
      if (input.kind === 'uninstall') {
        const removals = new Set(input.packages.map(packageNameFromSpec))
        ledger.userPackages = ledger.userPackages.filter((spec) => !removals.has(packageNameFromSpec(spec)))
      }
      if (input.kind === 'install-pack') {
        if (process.platform !== 'darwin' || process.arch !== 'arm64') {
          throw new Error('Capability packs are currently supported on Apple silicon Macs only.')
        }
        if (!ledger.capabilityPacks.includes(input.packId)) await this.downloadCapabilityPack(input.packId)
        ledger.capabilityPacks = [...new Set([...ledger.capabilityPacks, input.packId])]
      }
      if (input.kind === 'uninstall-pack') {
        ledger.capabilityPacks = ledger.capabilityPacks.filter((id) => id !== input.packId)
      }
      await this.runExclusive(() => this.rebuild(ledger, 'allowNetwork' in input ? input.allowNetwork : false))
      if (input.kind === 'uninstall-pack') await fs.rm(this.packRoot(input.packId), { recursive: true, force: true })
    } catch (error) {
      this.lastError = error instanceof Error ? error.message : String(error)
      throw error
    } finally {
      this.operation = undefined
      await this.publish()
    }
    return this.snapshot()
  }

  async clear(input: PythonSandboxClearInput): Promise<PythonSandboxSnapshot> {
    const roots = {
      downloads: this.downloadsRoot,
      'pip-cache': path.join(this.runtimeStateRoot, 'cache', 'pip'),
      temp: path.join(this.runtimeStateRoot, 'tmp'),
    }
    await fs.rm(roots[input.category], { recursive: true, force: true })
    return this.publish()
  }

  async reset(): Promise<PythonSandboxSnapshot> {
    await this.runExclusive(() => this.rebuild({ ...DEFAULT_LEDGER }, false))
    for (const pack of PACKS) await fs.rm(this.packRoot(pack.id), { recursive: true, force: true })
    return this.publish()
  }

  async snapshot(): Promise<PythonSandboxSnapshot> {
    const ledger = await this.readLedger()
    const report = await this.inspect()
    const base = await this.basePackageNames()
    const packPackages = new Set(ledger.capabilityPacks.flatMap((id) => this.pack(id).packages).map(normalizePackageName))
    const userPackages = new Set(ledger.userPackages.map(packageNameFromSpec))
    const reverse = new Map<string, string[]>()
    for (const item of report.installed) {
      for (const dependency of item.metadata.requires_dist ?? []) {
        const name = packageNameFromSpec(dependency)
        reverse.set(name, [...(reverse.get(name) ?? []), item.metadata.name])
      }
    }
    const packages: PythonSandboxPackage[] = await Promise.all(report.installed.map(async (item) => {
      const name = normalizePackageName(item.metadata.name)
      const source = base.has(name) ? 'base' : userPackages.has(name) ? 'user' : packPackages.has(name) ? 'capability-pack' : 'dependency'
      return {
        name: item.metadata.name,
        version: item.metadata.version,
        summary: item.metadata.summary,
        source,
        bytes: item.metadata_location ? await directorySize(path.dirname(item.metadata_location)) : 0,
        protected: source === 'base' || source === 'dependency',
        requested: Boolean(item.requested),
        reverseDependencies: unique(reverse.get(name) ?? []),
      }
    }))
    const storageItems: Array<PythonSandboxStorageItem & { root: string }> = [
      ['venv', 'Python 环境', this.activeVenv, false],
      ['capability-packs', '能力包', this.capabilityPacksRoot, false],
      ['downloads', '下载缓存', this.downloadsRoot, true],
      ['pip-cache', 'pip 缓存', path.join(this.runtimeStateRoot, 'cache', 'pip'), true],
      ['temp', '临时文件', path.join(this.runtimeStateRoot, 'tmp'), true],
      ['bundled-readonly', '应用内置资源', path.join(this.resourcesRoot, 'runtime'), false],
    ].map(([category, label, root, clearable]) => ({ category, label, root, bytes: 0, clearable }) as PythonSandboxStorageItem & { root: string })
    for (const item of storageItems) {
      item.bytes = await directorySize(item.root)
    }
    const storage: PythonSandboxStorageItem[] = storageItems.map(({ root: _root, ...item }) => item)
    const capabilityPacks = await Promise.all(PACKS.map(async (pack): Promise<PythonCapabilityPack> => ({
      ...pack,
      installed: ledger.capabilityPacks.includes(pack.id),
      diskBytes: await directorySize(this.packRoot(pack.id)),
      signatureStatus: await fileExists(path.join(this.packRoot(pack.id), '.verified.json')) ? 'verified' : 'missing',
    })))
    const python = resolveVenvPython(this.activeVenv)
    let pythonVersion: string | undefined
    try {
      pythonVersion = (await execFileAsync(python, ['--version'], { env: this.env() })).stdout.trim()
    } catch { /* not provisioned yet */ }
    return {
      healthy: Boolean(pythonVersion) && !this.lastError,
      pythonVersion,
      totalBytes: storage
        .filter((item) => item.category !== 'bundled-readonly')
        .reduce((sum, item) => sum + item.bytes, 0),
      storage,
      packages: packages.sort((a, b) => a.name.localeCompare(b.name)),
      capabilityPacks,
      operation: this.operation,
      error: this.lastError,
      updatedAt: Date.now(),
    }
  }
}
