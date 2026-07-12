import { execFile, spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import fs from 'node:fs/promises'
import path from 'node:path'
import { promisify } from 'node:util'
import type {
  SandboxContainerChangedPayload,
  SandboxContainerClearInput,
  SandboxContainerInstallPreview,
  SandboxContainerMutationInput,
  SandboxContainerOperation,
  SandboxContainerSnapshot,
} from '@/shared/ipc'
import { buildSandboxContainerSnapshot } from './sandboxContainerSnapshot'
import {
  DEFAULT_SANDBOX_CONTAINER_IMAGE,
  SANDBOX_CONTAINER_WORKDIR,
  assertAllowedPackageSpec,
  normalizePackageName,
  packageNameFromSpec,
  sandboxContainerName,
  type SandboxContainerInspectReport,
  unique,
} from './sandboxContainerUtils'

const execFileAsync = promisify(execFile)
const USER_PACKAGES_FILE = 'sandbox-container-packages.json'

export class SandboxContainerService {
  private readonly subscribers = new Set<(payload: SandboxContainerChangedPayload) => void>()
  private operation?: SandboxContainerOperation
  private imageBuild?: Promise<void>
  private lastError?: string

  constructor(
    private readonly runtimeStateRoot: string,
    private readonly baseRequirementsPath: string,
    private readonly imageBuildContextPath: string,
    private readonly runExclusive: <T>(operation: () => Promise<T>) => Promise<T> = (operation) => operation(),
  ) {}

  private get image(): string {
    return process.env.DOIY_SANDBOX_CONTAINER_IMAGE?.trim() || DEFAULT_SANDBOX_CONTAINER_IMAGE
  }

  private get name(): string {
    return sandboxContainerName(this.runtimeStateRoot)
  }

  private get downloadsRoot(): string {
    return path.join(this.runtimeStateRoot, 'downloads')
  }

  private get cacheRoot(): string {
    return path.join(this.runtimeStateRoot, 'container-cache')
  }

  private get tempRoot(): string {
    return path.join(this.runtimeStateRoot, 'tmp')
  }

  private get userPackagesPath(): string {
    return path.join(this.runtimeStateRoot, USER_PACKAGES_FILE)
  }

  subscribe(listener: (payload: SandboxContainerChangedPayload) => void): () => void {
    this.subscribers.add(listener)
    return () => this.subscribers.delete(listener)
  }

  private async publish(): Promise<SandboxContainerSnapshot> {
    const snapshot = await this.snapshot()
    for (const listener of this.subscribers) listener({ snapshot })
    return snapshot
  }

  private async docker(args: string[], options?: { timeout?: number; maxBuffer?: number }): Promise<{ stdout: string; stderr: string }> {
    return execFileAsync('docker', args, {
      timeout: options?.timeout ?? 120_000,
      maxBuffer: options?.maxBuffer ?? 16 * 1024 * 1024,
    })
  }

  private async requireDockerDaemon(): Promise<void> {
    try {
      await this.docker(['info', '--format', '{{.ServerVersion}}'], { timeout: 15_000 })
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      throw new Error(`Docker daemon is not reachable. Start Docker Desktop or a compatible Docker daemon, then retry. ${message}`)
    }
  }

  private async containerExists(): Promise<boolean> {
    try {
      const { stdout } = await this.docker(['ps', '-a', '--filter', `name=^/${this.name}$`, '--format', '{{.Names}}'])
      return stdout.split(/\r?\n/).some((line) => line.trim() === this.name)
    } catch {
      return false
    }
  }

  private async containerRunning(): Promise<boolean> {
    try {
      const { stdout } = await this.docker(['ps', '--filter', `name=^/${this.name}$`, '--format', '{{.Names}}'])
      return stdout.split(/\r?\n/).some((line) => line.trim() === this.name)
    } catch {
      return false
    }
  }

  private async imageExists(): Promise<boolean> {
    try {
      const { stdout } = await this.docker(['image', 'inspect', this.image, '--format', '{{.Id}}'])
      return stdout.trim().length > 0
    } catch {
      return false
    }
  }

  private async buildImage(): Promise<void> {
    if (this.imageBuild) return this.imageBuild
    this.imageBuild = (async () => {
      await fs.access(path.join(this.imageBuildContextPath, 'Dockerfile'))
      await this.docker(['build', '-t', this.image, this.imageBuildContextPath], {
        timeout: 20 * 60_000,
        maxBuffer: 32 * 1024 * 1024,
      })
    })()
    try {
      await this.imageBuild
    } finally {
      this.imageBuild = undefined
    }
  }

  private async ensureImage(): Promise<void> {
    await this.requireDockerDaemon()
    if (await this.imageExists()) return
    try {
      await this.buildImage()
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      throw new Error(`Sandbox image not found and automatic build failed: ${this.image}. Build context: ${this.imageBuildContextPath}. ${message}`)
    }
    if (!await this.imageExists()) {
      throw new Error(`Sandbox image was built but is still not visible to Docker: ${this.image}.`)
    }
  }

  private async mountedSources(): Promise<string[]> {
    if (!await this.containerExists()) return []
    try {
      const { stdout } = await this.docker(['inspect', this.name, '--format', '{{json .Mounts}}'])
      const mounts = JSON.parse(stdout || '[]') as Array<{ Type?: string; Source?: string }>
      return mounts
        .filter((mount) => mount.Type === 'bind' && typeof mount.Source === 'string')
        .map((mount) => path.resolve(mount.Source ?? ''))
        .filter(Boolean)
    } catch {
      return []
    }
  }

  private hasMountedRoot(root: string, mountedSources: string[]): boolean {
    const resolvedRoot = path.resolve(root)
    return mountedSources.some((source) => {
      const relative = path.relative(source, resolvedRoot)
      return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative))
    })
  }

  private async removeContainer(): Promise<void> {
    if (await this.containerExists()) {
      await this.docker(['rm', '-f', this.name], { timeout: 120_000 })
    }
  }

  private async readUserPackages(): Promise<string[]> {
    const text = await fs.readFile(this.userPackagesPath, 'utf8')
    const parsed = JSON.parse(text) as unknown
    if (!Array.isArray(parsed)) throw new Error(`Invalid sandbox container package ledger: ${this.userPackagesPath}`)
    return unique(parsed.map((item) => assertAllowedPackageSpec(String(item))))
  }

  private async loadUserPackages(): Promise<string[]> {
    try {
      return await this.readUserPackages()
    } catch (error) {
      if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') return []
      throw error
    }
  }

  private async writeUserPackages(packages: string[]): Promise<void> {
    await fs.mkdir(this.runtimeStateRoot, { recursive: true })
    await fs.writeFile(this.userPackagesPath, `${JSON.stringify(unique(packages.map(assertAllowedPackageSpec)), null, 2)}\n`, 'utf8')
  }

  private async installPackages(packages: string[], allowNetwork: boolean): Promise<void> {
    const requested = unique(packages.map(assertAllowedPackageSpec))
    if (requested.length === 0) return
    const args = ['exec', this.name, 'python', '-m', 'pip', 'install', '--upgrade']
    if (!allowNetwork) args.push('--no-index')
    args.push(...requested)
    await this.docker(args, { timeout: 300_000, maxBuffer: 16 * 1024 * 1024 })
  }

  private async ensureContainer(roots: string[] = [process.cwd()]): Promise<void> {
    await this.ensureImage()
    await fs.mkdir(this.downloadsRoot, { recursive: true })
    await fs.mkdir(this.cacheRoot, { recursive: true })
    await fs.mkdir(this.tempRoot, { recursive: true })

    const resolvedRoots = unique(roots.map((root) => path.resolve(root)))
    if (await this.containerExists()) {
      const mountedSources = await this.mountedSources()
      if (resolvedRoots.some((root) => !this.hasMountedRoot(root, mountedSources))) {
        await this.removeContainer()
      }
    }

    if (!await this.containerExists()) {
      const mounts = resolvedRoots.flatMap((root) => ['--mount', `type=bind,source=${root},target=${root}`])
      await this.docker([
        'run',
        '-d',
        '--name',
        this.name,
        '--cap-drop',
        'ALL',
        '--security-opt',
        'no-new-privileges',
        '-e',
        `PIP_CACHE_DIR=${this.cacheRoot}`,
        '-e',
        `TMPDIR=${this.tempRoot}`,
        '--mount',
        `type=bind,source=${this.downloadsRoot},target=${this.downloadsRoot}`,
        '--mount',
        `type=bind,source=${this.cacheRoot},target=${this.cacheRoot}`,
        '--mount',
        `type=bind,source=${this.tempRoot},target=${this.tempRoot}`,
        ...mounts,
        '-w',
        SANDBOX_CONTAINER_WORKDIR,
        this.image,
      ], { timeout: 180_000 })
      await this.installPackages(await this.loadUserPackages(), true)
      return
    }

    if (!await this.containerRunning()) {
      await this.docker(['start', this.name])
    }
  }

  private async inspect(): Promise<SandboxContainerInspectReport> {
    await this.ensureContainer()
    const { stdout } = await this.docker(['exec', this.name, 'python', '-m', 'pip', 'inspect', '--local'], {
      maxBuffer: 16 * 1024 * 1024,
    })
    return JSON.parse(stdout) as SandboxContainerInspectReport
  }

  private async basePackageNames(): Promise<Set<string>> {
    const text = await fs.readFile(this.baseRequirementsPath, 'utf8')
    return new Set(text.split(/\r?\n/).map((line) => line.replace(/\s+#.*$/, '').trim())
      .filter((line) => line && !line.startsWith('-'))
      .map(packageNameFromSpec))
  }

  async missingPackages(packages: string[]): Promise<string[]> {
    const installed = new Set((await this.inspect()).installed.map((item) => normalizePackageName(item.metadata.name)))
    return unique(packages.map(assertAllowedPackageSpec))
      .filter((spec) => !installed.has(packageNameFromSpec(spec)))
  }

  async spawnShell(command: string, cwd: string, roots: string[]): Promise<ChildProcessWithoutNullStreams> {
    await this.ensureContainer(roots)
    const child = spawn('docker', ['exec', '-w', cwd, this.name, 'bash', '-lc', command], {
      stdio: ['pipe', 'pipe', 'pipe'],
    })
    child.stdin.end()
    return child
  }

  async executionEnvironment(): Promise<Record<string, string>> {
    await this.ensureContainer()
    return {
      DOIY_SANDBOX_CONTAINER_BACKEND: 'docker',
      DOIY_SANDBOX_CONTAINER_NAME: this.name,
      DOIY_SANDBOX_CONTAINER_IMAGE: this.image,
    }
  }

  async previewInstall(packages: string[], allowNetwork: boolean): Promise<SandboxContainerInstallPreview> {
    await this.ensureContainer()
    const requested = unique(packages.map(assertAllowedPackageSpec))
    const args = ['exec', this.name, 'python', '-m', 'pip', 'install', '--dry-run', '--report', '-', '--quiet']
    if (!allowNetwork) args.push('--no-index')
    args.push(...requested)
    const { stdout } = await this.docker(args, { maxBuffer: 16 * 1024 * 1024 })
    const report = JSON.parse(stdout) as { install?: Array<{ metadata: { name: string; version: string }; requested: boolean; download_info?: { url?: string } }> }
    return {
      requested,
      source: allowNetwork ? 'network' : 'offline',
      installs: (report.install ?? []).map((item) => ({
        name: item.metadata.name,
        version: item.metadata.version,
        requested: item.requested,
        downloadUrl: item.download_info?.url,
      })),
    }
  }

  async mutate(input: SandboxContainerMutationInput): Promise<SandboxContainerSnapshot> {
    if (this.operation) throw new Error('A sandbox container operation is already running.')
    this.operation = { kind: input.kind, label: input.kind, startedAt: Date.now() }
    this.lastError = undefined
    await this.publish()
    try {
      await this.runExclusive(async () => {
        await this.ensureContainer()
        if (input.kind === 'install') {
          const packages = unique(input.packages.map(assertAllowedPackageSpec))
          await this.installPackages(packages, input.allowNetwork)
          await this.writeUserPackages(unique([...(await this.loadUserPackages()), ...packages]))
        }
        if (input.kind === 'uninstall') {
          const packages = unique(input.packages.map(assertAllowedPackageSpec))
          await this.docker(['exec', this.name, 'python', '-m', 'pip', 'uninstall', '-y', ...packages], {
            timeout: 180_000,
            maxBuffer: 16 * 1024 * 1024,
          })
          const removals = new Set(packages.map(packageNameFromSpec))
          await this.writeUserPackages((await this.loadUserPackages()).filter((spec) => !removals.has(packageNameFromSpec(spec))))
        }
      })
    } catch (error) {
      this.lastError = error instanceof Error ? error.message : String(error)
      throw error
    } finally {
      this.operation = undefined
      await this.publish()
    }
    return this.snapshot()
  }

  async clear(input: SandboxContainerClearInput): Promise<SandboxContainerSnapshot> {
    const roots = {
      downloads: this.downloadsRoot,
      'pip-cache': this.cacheRoot,
      temp: this.tempRoot,
    }
    await fs.rm(roots[input.category], { recursive: true, force: true })
    return this.publish()
  }

  async reset(): Promise<SandboxContainerSnapshot> {
    await this.runExclusive(async () => {
      await this.removeContainer()
      await this.writeUserPackages([])
      await this.ensureContainer()
    })
    return this.publish()
  }

  async snapshot(): Promise<SandboxContainerSnapshot> {
    let report: SandboxContainerInspectReport = { version: '1', installed: [] }
    let runtimeVersion: string | undefined
    try {
      await this.ensureContainer()
      report = await this.inspect()
      runtimeVersion = (await this.docker(['exec', this.name, 'python', '--version'])).stdout.trim()
      this.lastError = undefined
    } catch (error) {
      this.lastError = error instanceof Error ? error.message : String(error)
    }

    let basePackageNames = new Set<string>()
    try {
      basePackageNames = await this.basePackageNames()
    } catch (error) {
      this.lastError = error instanceof Error ? error.message : String(error)
    }

    return buildSandboxContainerSnapshot({
      report,
      runtimeVersion,
      image: this.image,
      runtimeStateRoot: this.runtimeStateRoot,
      downloadsRoot: this.downloadsRoot,
      cacheRoot: this.cacheRoot,
      tempRoot: this.tempRoot,
      basePackageNames,
      operation: this.operation,
      error: this.lastError,
    })
  }
}
