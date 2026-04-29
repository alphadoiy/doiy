import fs from 'node:fs/promises'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import type {
  RuntimeHealthCheckResult,
  RuntimeProvisionOptions,
  RuntimeProvisionResult,
  RuntimeDetectResult,
  RuntimeExecRequest,
  RuntimeExecResult,
  RuntimeProvider,
} from '../types'
import type { BundledPythonManager } from '../BundledPythonManager'
import { getLogger } from '../../logging/LoggerService'
import { resolveVenvPython } from '../paths'

const execFileAsync = promisify(execFile)
const logger = getLogger('runtime.python')

type PythonProviderOptions = {
  customPath?: string
  defaultVenvRoot?: string
  bundledManager?: BundledPythonManager
}

type CommandSpec = { file: string; args: string[] }

type CachedDetect = {
  result: RuntimeDetectResult
  expiresAt: number
}

const DETECT_CACHE_TTL_MS = 10_000

/**
 * Name of the marker file written into a venv after packages are successfully
 * installed.  The file contains the sorted, newline-joined list of package specs
 * so we can detect when the required set changes.
 */
const PROVISION_MARKER = '.provisioned-packages'

function splitCommand(input: string): string[] {
  return input.trim().split(/\s+/).filter(Boolean)
}

/**
 * Build the canonical marker content for a list of package specs.
 * Sorted + joined so the comparison is order-independent.
 */
function buildMarkerContent(packages: string[]): string {
  return [...packages].sort().join('\n')
}

export class PythonRuntimeProvider implements RuntimeProvider {
  readonly id = 'python'
  readonly displayName = 'Python'
  readonly capabilities = ['python.core', 'python.ml', 'python.ocr', 'python.science'] as const

  private detectCache: CachedDetect | null = null

  constructor(private readonly options: PythonProviderOptions = {}) {}

  private async resolvePythonExecutable(): Promise<{ executablePath: string; source: 'bundled' | 'custom' | 'venv' | 'system' } | null> {
    const candidates: Array<{ path: string; source: 'bundled' | 'custom' | 'venv' | 'system' }> = []

    if (this.options.bundledManager) {
      const bundledPath = this.options.bundledManager.getExecutablePath()
      candidates.push({ path: bundledPath, source: 'bundled' })
    }

    if (this.options.defaultVenvRoot) {
      const defaultVenvPython = resolveVenvPython(path.join(this.options.defaultVenvRoot, 'default'))
      candidates.push({ path: defaultVenvPython, source: 'venv' })
    }

    if (this.options.customPath) {
      candidates.push({ path: this.options.customPath, source: 'custom' })
    }

    if (process.env.PYTHON_PATH) {
      candidates.push({ path: process.env.PYTHON_PATH, source: 'custom' })
    }

    candidates.push({ path: 'python3', source: 'system' })
    candidates.push({ path: 'python', source: 'system' })

    for (const candidate of candidates) {
      try {
        await execFileAsync(candidate.path, ['--version'], { windowsHide: true })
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

  async detect(): Promise<RuntimeDetectResult> {
    // Return cached result if still valid
    if (this.detectCache && Date.now() < this.detectCache.expiresAt) {
      return this.detectCache.result
    }

    const resolved = await this.resolvePythonExecutable()
    if (!resolved) {
      const result: RuntimeDetectResult = {
        available: false,
        error: 'Python executable not found. Tried bundled, venv, custom path, PYTHON_PATH, python3, python.',
      }
      this.detectCache = { result, expiresAt: Date.now() + DETECT_CACHE_TTL_MS }
      return result
    }

    try {
      const execResult = await execFileAsync(resolved.executablePath, ['--version'], { windowsHide: true })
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
    const strategy = options?.strategy ?? 'system'

    if (strategy === 'bundled') {
      if (!this.options.bundledManager) {
        return { success: false, error: 'Bundled Python manager is not configured.' }
      }
      const hasBundled = await this.options.bundledManager.hasBundledPython()
      if (!hasBundled) {
        return { success: false, error: 'Bundled Python not found in resources/runtime/python.' }
      }
      if (options?.venvPath || options?.packages?.length) {
        const name = options?.venvPath ? path.basename(options.venvPath) : 'default'
        const venvPath = await this.options.bundledManager.ensureVenv(name, options?.packages)
        // Invalidate detect cache after provision
        this.detectCache = null
        return { success: true, runtimePath: venvPath }
      }
      return { success: true, runtimePath: this.options.bundledManager.getExecutablePath() }
    }

    const detected = await this.detect()
    if (!detected.available || !detected.executablePath) {
      return { success: false, error: detected.error || 'Python is not available.' }
    }

    if (strategy === 'system') {
      return { success: true, runtimePath: detected.executablePath }
    }

    // ── venv strategy ───────────────────────────────────────────────────────

    if (!this.options.defaultVenvRoot && !options?.venvPath) {
      return { success: false, error: 'Venv strategy requires defaultVenvRoot or explicit venvPath.' }
    }

    const venvPath = options?.venvPath || path.join(this.options.defaultVenvRoot!, 'default')
    const venvPython = resolveVenvPython(venvPath)

    try {
      // Create venv only if it doesn't exist yet (idempotent)
      let venvExists = false
      try {
        await fs.access(venvPython)
        venvExists = true
      } catch { /* venv does not exist */ }

      if (!venvExists) {
        logger.info({ venvPath }, 'creating python venv')
        await fs.mkdir(path.dirname(venvPath), { recursive: true })
        await execFileAsync(detected.executablePath, ['-m', 'venv', venvPath], { windowsHide: true })
      }

      // Install packages — skip if already provisioned with the same set
      if (options?.packages?.length) {
        const markerPath = path.join(venvPath, PROVISION_MARKER)
        const expectedMarker = buildMarkerContent(options.packages)

        let alreadyProvisioned = false
        try {
          const existing = await fs.readFile(markerPath, 'utf-8')
          alreadyProvisioned = existing.trim() === expectedMarker
        } catch { /* marker doesn't exist yet */ }

        if (alreadyProvisioned) {
          logger.info({ venvPath }, 'venv packages already provisioned, skipping pip install')
        } else {
          logger.info({ venvPath, packages: options.packages }, 'installing packages into venv')
          const pipArgs = ['-m', 'pip', 'install', '--upgrade', ...options.packages]
          await execFileAsync(venvPython, pipArgs, {
            windowsHide: true,
            timeout: 120_000,
          })
          await fs.writeFile(markerPath, expectedMarker, 'utf-8')
        }
      }

      // Invalidate detect cache after provision
      this.detectCache = null
      return { success: true, runtimePath: venvPath }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      logger.warn({ venvPath, message }, 'python venv provision failed')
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
      await execFileAsync(detected.executablePath, ['-c', 'print("ok")'], { windowsHide: true })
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
    const { file, args } = this.buildExecSpec(detected.executablePath, request)

    try {
      const { stdout, stderr } = await execFileAsync(file, args, {
        cwd: request.cwd,
        env: request.env ? { ...process.env, ...request.env } : process.env,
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
