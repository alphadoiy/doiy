import fs from 'node:fs/promises'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { resolveVenvPython } from './paths'

const execFileAsync = promisify(execFile)

export class BundledPythonManager {
  constructor(
    private readonly resourcesDir: string,
    private readonly userDataDir: string,
  ) {}

  private resolvePlatformDir(): string {
    return `${process.platform}-${process.arch}`
  }

  getExecutablePath(): string {
    const platformDir = this.resolvePlatformDir()
    const exe = process.platform === 'win32' ? 'python.exe' : 'python3'
    return path.join(this.resourcesDir, 'runtime', 'python', platformDir, exe)
  }

  getDefaultVenvRoot(): string {
    return path.join(this.userDataDir, 'runtime', 'venvs')
  }

  /** Delegates to the shared {@link resolveVenvPython} utility. */
  getVenvPythonPath(venvPath: string): string {
    return resolveVenvPython(venvPath)
  }

  async hasBundledPython(): Promise<boolean> {
    const executable = this.getExecutablePath()
    try {
      await fs.access(executable)
      return true
    } catch {
      return false
    }
  }

  async ensureVenv(name: string, packages?: string[]): Promise<string> {
    const venvRoot = this.getDefaultVenvRoot()
    const venvPath = path.join(venvRoot, name)
    const bundledPython = this.getExecutablePath()
    const venvPython = resolveVenvPython(venvPath)

    await fs.mkdir(venvRoot, { recursive: true })

    try {
      await fs.access(venvPython)
    } catch {
      await execFileAsync(bundledPython, ['-m', 'venv', venvPath], { windowsHide: true })
    }

    if (packages && packages.length > 0) {
      // Use `python -m pip` instead of calling the pip binary directly,
      // consistent with PythonRuntimeProvider.provision().
      await execFileAsync(venvPython, ['-m', 'pip', 'install', '--upgrade', ...packages], {
        windowsHide: true,
      })
    }

    return venvPath
  }
}
