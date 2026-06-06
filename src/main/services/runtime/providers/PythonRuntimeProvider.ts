import fs from 'node:fs/promises'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import type {
  RuntimeHealthCheckResult,
  RuntimeProvisionOptions,
  RuntimeProvisionResult,
  RuntimeDetectResult,
  RuntimeCapability,
  RuntimeExecRequest,
  RuntimeExecResult,
  RuntimeProvider,
} from '../types'
import type { BundledPythonManager } from '../BundledPythonManager'
import { getLogger } from '../../logging/LoggerService'
import { resolveVenvPython } from '../paths'
import { sanitizedRuntimeEnvironment } from '../environment'

const execFileAsync = promisify(execFile)
const logger = getLogger('runtime.python')

type PythonProviderOptions = {
  id?: string
  displayName?: string
  capabilities?: readonly RuntimeCapability[]
  customPath?: string
  defaultVenvRoot?: string
  bundledManager?: BundledPythonManager
  allowBundledRuntimeFallback?: boolean
  allowCustomRuntimeFallback?: boolean
  allowSystemRuntimeFallback?: boolean
  allowSystemBootstrap?: boolean
  healthCheckScript?: string
  runtimeStateRoot?: string
  runtimeEnv?: Record<string, string>
  provisionFingerprint?: string
}

type CommandSpec = { file: string; args: string[] }

type CachedDetect = {
  result: RuntimeDetectResult
  expiresAt: number
}

const DETECT_CACHE_TTL_MS = 10_000

/**
 * Name of the marker file written into a venv after packages are successfully
 * installed. The content fingerprint changes whenever install options or a
 * referenced requirements file changes.
 */
const PROVISION_MARKER = '.provisioned-packages'

function splitCommand(input: string): string[] {
  return input.trim().split(/\s+/).filter(Boolean)
}

function applySandbox(spec: CommandSpec, request: RuntimeExecRequest): CommandSpec {
  return request.sandbox
    ? { file: request.sandbox.command, args: [...request.sandbox.argsPrefix, spec.file, ...spec.args] }
    : spec
}

async function packageInstallDetail(packages: string[]): Promise<string> {
  const requirementIndex = packages.findIndex((item) => item === '-r' || item === '--requirement')
  if (requirementIndex >= 0 && packages[requirementIndex + 1]) {
    try {
      const requirementsPath = packages[requirementIndex + 1]
      const requirements = (await fs.readFile(requirementsPath, 'utf8'))
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line && !line.startsWith('#'))
        .map((line) => line.split(/[=<>~! ]/)[0])
        .filter(Boolean)
      if (requirements.length > 0) {
        return `安装 ${requirements.slice(0, 3).join(', ')}${requirements.length > 3 ? ` 等 ${requirements.length} 项` : ''}`
      }
    } catch { /* fall back to file name */ }
    return `安装 ${path.basename(packages[requirementIndex + 1])} 中的基础依赖`
  }
  const namedPackages = packages.filter((item) => !item.startsWith('-'))
  if (namedPackages.length === 0) return '安装基础依赖'
  return `安装 ${namedPackages.slice(0, 3).join(', ')}${namedPackages.length > 3 ? ` 等 ${namedPackages.length} 项` : ''}`
}

/**
 * Build the canonical marker content for a list of package specs.
 * Requirements file contents are included so edits trigger reprovisioning.
 */
async function buildMarkerContent(packages: string[], bootstrapPythonPath: string, bootstrapPythonIdentity: string, provisionFingerprint?: string): Promise<string> {
  const markerParts: string[] = [
    `bootstrap:${bootstrapPythonPath}`,
    `bootstrap-identity:${bootstrapPythonIdentity}`,
  ]
  if (provisionFingerprint) {
    markerParts.push(`runtime:${provisionFingerprint}`)
  }

  for (let index = 0; index < packages.length; index += 1) {
    const spec = packages[index]
    if ((spec === '-r' || spec === '--requirement') && packages[index + 1]) {
      const requirementsPath = packages[index + 1]
      const requirements = await fs.readFile(requirementsPath, 'utf-8')
      markerParts.push(`${spec}\n${requirements.trim()}`)
      index += 1
      continue
    }
    markerParts.push(spec)
  }

  const content = markerParts.sort().join('\n')
  return `sha256:${createHash('sha256').update(content).digest('hex')}`
}

export class PythonRuntimeProvider implements RuntimeProvider {
  readonly id: string
  readonly displayName: string
  readonly capabilities: readonly RuntimeCapability[]

  private detectCache: CachedDetect | null = null
  private runtimeUnavailableReason: string | null = null

  constructor(private readonly options: PythonProviderOptions = {}) {
    this.id = options.id ?? 'python'
    this.displayName = options.displayName ?? 'Python'
    this.capabilities = options.capabilities ?? ['python.core', 'python.ml', 'python.ocr', 'python.science']
  }

  private resolveManagedVenvPath(): string {
    if (!this.options.defaultVenvRoot) {
      throw new Error('Managed Python runtime requires defaultVenvRoot.')
    }
    return path.join(this.options.defaultVenvRoot, 'default')
  }

  disableRuntime(reason: string): void {
    this.runtimeUnavailableReason = reason
    this.detectCache = null
  }

  private async getPythonEnv(extraEnv?: Record<string, string>, envPolicy: 'inherit' | 'sanitized' = 'inherit'): Promise<NodeJS.ProcessEnv> {
    const processEnv = envPolicy === 'sanitized' ? sanitizedRuntimeEnvironment() : process.env
    if (!this.options.runtimeStateRoot) {
      return { ...processEnv, ...this.options.runtimeEnv, ...extraEnv }
    }

    const cacheRoot = path.join(this.options.runtimeStateRoot, 'cache')
    const pipCache = path.join(cacheRoot, 'pip')
    const pycache = path.join(cacheRoot, 'pycache')
    const temp = path.join(this.options.runtimeStateRoot, 'tmp')
    const userBase = path.join(this.options.runtimeStateRoot, 'userbase')
    await Promise.all([
      fs.mkdir(pipCache, { recursive: true }),
      fs.mkdir(pycache, { recursive: true }),
      fs.mkdir(temp, { recursive: true }),
      fs.mkdir(userBase, { recursive: true }),
    ])

    return {
      ...processEnv,
      ...this.options.runtimeEnv,
      ...extraEnv,
      PIP_CACHE_DIR: pipCache,
      PIP_CONFIG_FILE: process.platform === 'win32' ? 'NUL' : '/dev/null',
      PIP_DISABLE_PIP_VERSION_CHECK: '1',
      PIP_NO_INPUT: '1',
      PYTHONNOUSERSITE: '1',
      PYTHONHOME: '',
      PYTHONPATH: '',
      PYTHONPYCACHEPREFIX: pycache,
      PYTHONUSERBASE: userBase,
      TMPDIR: temp,
      TEMP: temp,
      TMP: temp,
      XDG_CACHE_HOME: cacheRoot,
      ...extraEnv,
    }
  }

  private async resolveRuntimePythonExecutable(): Promise<{ executablePath: string; source: 'bundled' | 'custom' | 'venv' | 'system' } | null> {
    const candidates: Array<{ path: string; source: 'bundled' | 'custom' | 'venv' | 'system' }> = []

    if (this.options.defaultVenvRoot) {
      const defaultVenvPython = resolveVenvPython(path.join(this.options.defaultVenvRoot, 'default'))
      candidates.push({ path: defaultVenvPython, source: 'venv' })
    }

    if (this.options.allowBundledRuntimeFallback !== false && this.options.bundledManager) {
      candidates.push({ path: this.options.bundledManager.getExecutablePath(), source: 'bundled' })
    }

    if (this.options.allowCustomRuntimeFallback !== false) {
      if (this.options.customPath) {
        candidates.push({ path: this.options.customPath, source: 'custom' })
      }

      if (process.env.PYTHON_PATH) {
        candidates.push({ path: process.env.PYTHON_PATH, source: 'custom' })
      }
    }

    if (this.options.allowSystemRuntimeFallback !== false) {
      candidates.push({ path: 'python3', source: 'system' })
      candidates.push({ path: 'python', source: 'system' })
    }

    return this.findFirstExecutable(candidates)
  }

  private async resolveBootstrapPythonExecutable(): Promise<{ executablePath: string; source: 'bundled' | 'custom' | 'system' } | null> {
    const candidates: Array<{ path: string; source: 'bundled' | 'custom' | 'system' }> = []

    if (this.options.bundledManager) {
      candidates.push({ path: this.options.bundledManager.getExecutablePath(), source: 'bundled' })
    }

    if (this.options.allowCustomRuntimeFallback !== false) {
      if (this.options.customPath) {
        candidates.push({ path: this.options.customPath, source: 'custom' })
      }

      if (process.env.PYTHON_PATH) {
        candidates.push({ path: process.env.PYTHON_PATH, source: 'custom' })
      }
    }

    if (this.options.allowSystemBootstrap !== false) {
      candidates.push({ path: 'python3', source: 'system' })
      candidates.push({ path: 'python', source: 'system' })
    }

    return this.findFirstExecutable(candidates)
  }

  private async findFirstExecutable<T extends { path: string; source: 'bundled' | 'custom' | 'venv' | 'system' }>(
    candidates: T[],
  ): Promise<{ executablePath: string; source: T['source'] } | null> {
    const env = await this.getPythonEnv()
    for (const candidate of candidates) {
      try {
        await execFileAsync(candidate.path, ['--version'], { env, windowsHide: true })
        return { executablePath: candidate.path, source: candidate.source }
      } catch {
        continue
      }
    }

    return null
  }

  private buildExecSpec(pythonPath: string, request: RuntimeExecRequest): CommandSpec {
    switch (request.mode) {
      case 'script':
        return { file: pythonPath, args: ['-c', request.content] }
      case 'module':
        return { file: pythonPath, args: ['-m', request.content] }
      case 'file':
        return { file: pythonPath, args: [request.content, ...(request.args ?? [])] }
      case 'command': {
        const parts = splitCommand(request.content)
        if (parts.length === 0) throw new Error('Runtime command is empty')
        return { file: parts[0], args: parts.slice(1) }
      }
      default:
        throw new Error(`Unsupported runtime mode: ${String(request.mode)}`)
    }
  }

  private async ensureVenvPip(venvPython: string, onProgress?: RuntimeProvisionOptions['onProgress']): Promise<void> {
    onProgress?.({ phase: 'ensurepip', label: '检查 pip', detail: '确认虚拟环境里的 pip 可用', progress: 45 })
    const env = await this.getPythonEnv()
    try {
      await execFileAsync(venvPython, ['-m', 'pip', '--version'], { env, windowsHide: true })
    } catch {
      logger.info({ venvPython }, 'bootstrapping pip in python venv')
      await execFileAsync(venvPython, ['-m', 'ensurepip', '--upgrade', '--default-pip'], { env, windowsHide: true })
    }
  }

  private async getPythonIdentity(pythonPath: string): Promise<string> {
    const { stdout } = await execFileAsync(pythonPath, [
      '-c',
      'import platform, sys; print(f"{platform.python_implementation()}:{platform.python_version()}:{sys.version}")',
    ], {
      env: await this.getPythonEnv(),
      windowsHide: true,
    })
    return stdout.trim()
  }

  async detect(): Promise<RuntimeDetectResult> {
    if (this.runtimeUnavailableReason) {
      return {
        available: false,
        error: this.runtimeUnavailableReason,
      }
    }

    // Return cached result if still valid
    if (this.detectCache && Date.now() < this.detectCache.expiresAt) {
      return this.detectCache.result
    }

    const resolved = await this.resolveRuntimePythonExecutable()
    if (!resolved) {
      const result: RuntimeDetectResult = {
        available: false,
        error: this.options.allowSystemRuntimeFallback === false
          ? 'Python runtime executable not found. The project venv is unavailable and system Python runtime fallback is disabled.'
          : 'Python executable not found. Tried bundled, venv, custom path, PYTHON_PATH, python3, python.',
      }
      this.detectCache = { result, expiresAt: Date.now() + DETECT_CACHE_TTL_MS }
      return result
    }

    try {
      const execResult = await execFileAsync(resolved.executablePath, ['--version'], {
        env: await this.getPythonEnv(),
        windowsHide: true,
      })
      const versionText = `${execResult.stdout || ''} ${execResult.stderr || ''}`.trim()
      const result: RuntimeDetectResult = {
        available: true,
        executablePath: resolved.executablePath,
        version: versionText,
        source: resolved.source,
      }
      this.detectCache = { result, expiresAt: Date.now() + DETECT_CACHE_TTL_MS }
      return result
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      const result: RuntimeDetectResult = {
        available: false,
        executablePath: resolved.executablePath,
        error: message,
      }
      this.detectCache = { result, expiresAt: Date.now() + DETECT_CACHE_TTL_MS }
      return result
    }
  }

  async provision(options?: RuntimeProvisionOptions): Promise<RuntimeProvisionResult> {
    try {
      const venvPath = this.resolveManagedVenvPath()
      const venvPython = resolveVenvPython(venvPath)
      const bootstrapPython = await this.resolveBootstrapPythonExecutable()
      if (!bootstrapPython) {
        return { success: false, error: 'Python bootstrap executable not found. Install bundled Python resources or enable a development bootstrap interpreter.' }
      }
      const bootstrapPythonIdentity = await this.getPythonIdentity(bootstrapPython.executablePath)

      // Create venv only if it doesn't exist yet (idempotent)
      let venvExists = false
      try {
        await fs.access(venvPython)
        venvExists = true
      } catch { /* venv does not exist */ }

      if (!venvExists) {
        options?.onProgress?.({ phase: 'venv-create', label: '创建 Python 环境', detail: path.basename(venvPath), progress: 30 })
        logger.info({ venvPath }, 'creating python venv')
        await fs.mkdir(path.dirname(venvPath), { recursive: true })
        try {
          await execFileAsync(bootstrapPython.executablePath, ['-m', 'venv', venvPath], {
            env: await this.getPythonEnv(),
            windowsHide: true,
          })
        } catch (error) {
          // Some Python distributions leave a usable interpreter behind when
          // their initial ensurepip step fails. The explicit check below can
          // repair that partial venv on this run or the next startup.
          try {
            await fs.access(venvPython)
            logger.warn({ venvPath }, 'python venv creation reported an error; attempting repair')
          } catch {
            throw error
          }
        }
      }

      await this.ensureVenvPip(venvPython, options?.onProgress)

      // Install packages — skip if already provisioned with the same set
      if (options?.packages?.length) {
        const markerPath = path.join(venvPath, PROVISION_MARKER)
        const expectedMarker = await buildMarkerContent(
          options.packages,
          bootstrapPython.executablePath,
          bootstrapPythonIdentity,
          this.options.provisionFingerprint,
        )

        let alreadyProvisioned = false
        try {
          const existing = await fs.readFile(markerPath, 'utf-8')
          alreadyProvisioned = existing.trim() === expectedMarker
        } catch { /* marker doesn't exist yet */ }

        if (alreadyProvisioned) {
          logger.info({ venvPath }, 'venv packages already provisioned, skipping pip install')
        } else {
          if (venvExists) {
            logger.info({ venvPath }, 'python requirements changed; rebuilding venv')
            await fs.rm(venvPath, { recursive: true, force: true })
            return this.provision(options)
          }
          logger.info({ venvPath, packages: options.packages }, 'installing packages into venv')
          options.onProgress?.({
            phase: 'pip-install',
            label: '安装基础依赖',
            detail: await packageInstallDetail(options.packages),
            progress: 68,
          })
          const pipArgs = ['-m', 'pip', 'install', '--upgrade', ...options.packages]
          await execFileAsync(venvPython, pipArgs, {
            env: await this.getPythonEnv(),
            windowsHide: true,
            timeout: 120_000,
          })
          await fs.writeFile(markerPath, expectedMarker, 'utf-8')
        }
      }

      // Invalidate detect cache after provision
      this.runtimeUnavailableReason = null
      this.detectCache = null
      return { success: true, runtimePath: venvPath }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      logger.warn({ message }, 'python venv provision failed')
      return { success: false, error: message }
    }
  }

  async healthCheck(): Promise<RuntimeHealthCheckResult> {
    const startedAt = Date.now()
    // Reuse cached detect result to avoid a redundant subprocess
    const detected = await this.detect()
    if (!detected.available || !detected.executablePath) {
      return {
        healthy: false,
        latencyMs: Date.now() - startedAt,
        capabilities: [...this.capabilities],
        error: detected.error || 'Python unavailable',
      }
    }

    try {
      await execFileAsync(detected.executablePath, ['-c', this.options.healthCheckScript ?? 'print("ok")'], {
        env: await this.getPythonEnv(),
        windowsHide: true,
      })
      return {
        healthy: true,
        latencyMs: Date.now() - startedAt,
        version: detected.version,
        capabilities: [...this.capabilities],
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      return {
        healthy: false,
        latencyMs: Date.now() - startedAt,
        capabilities: [...this.capabilities],
        error: message,
      }
    }
  }

  async execute(request: RuntimeExecRequest): Promise<RuntimeExecResult> {
    // Reuse cached detect result to avoid a redundant subprocess
    const detected = await this.detect()
    if (!detected.available || !detected.executablePath) {
      throw new Error(detected.error || 'Python runtime unavailable')
    }

    const startedAt = Date.now()
    const { file, args } = applySandbox(this.buildExecSpec(detected.executablePath, request), request)

    try {
      const { stdout, stderr } = await execFileAsync(file, args, {
        cwd: request.cwd,
        env: await this.getPythonEnv(request.env, request.envPolicy),
        timeout: request.timeoutMs,
        maxBuffer: 1024 * 1024 * 10,
        windowsHide: true,
      })
      return {
        exitCode: 0,
        stdout: stdout ?? '',
        stderr: stderr ?? '',
        durationMs: Date.now() - startedAt,
      }
    } catch (error) {
      const errorLike = error as NodeJS.ErrnoException & { code?: string | number; stdout?: string; stderr?: string }
      return {
        exitCode: typeof errorLike.code === 'number' ? errorLike.code : 1,
        stdout: errorLike.stdout ?? '',
        stderr: errorLike.stderr ?? (errorLike.message || String(error)),
        durationMs: Date.now() - startedAt,
      }
    }
  }

  async teardown(): Promise<void> {}
}
