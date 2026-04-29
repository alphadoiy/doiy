import fs from 'node:fs/promises'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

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

  getVenvPythonPath(venvPath: string): string {
    if (process.platform === 'win32') {
      return path.join(venvPath, 'Scripts', 'python.exe')
    }
    return path.join(venvPath, 'bin', 'python3')
  }

  private getVenvPipPath(venvPath: string): string {
    if (process.platform === 'win32') {
      return path.join(venvPath, 'Scripts', 'pip.exe')
    }
    return path.join(venvPath, 'bin', 'pip')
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

    await fs.mkdir(venvRoot, { recursive: true })

    try {
      await fs.access(this.getVenvPythonPath(venvPath))
    } catch {
      await execFileAsync(bundledPython, ['-m', 'venv', venvPath], { windowsHide: true })
    }

    if (packages && packages.length > 0) {
      const pip = this.getVenvPipPath(venvPath)
      await execFileAsync(pip, ['install', '--upgrade', ...packages], { windowsHide: true })
    }

    return venvPath
  }
}
