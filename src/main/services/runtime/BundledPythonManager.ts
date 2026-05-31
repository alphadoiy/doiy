import fs from 'node:fs/promises'
import path from 'node:path'
import { createHash } from 'node:crypto'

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
    if (process.platform === 'win32') {
      return path.join(this.resourcesDir, 'runtime', 'python', platformDir, 'python.exe')
    }
    return path.join(this.resourcesDir, 'runtime', 'python', platformDir, 'bin', 'python3')
  }

  getDefaultVenvRoot(): string {
    return path.join(this.userDataDir, 'runtime', 'venvs')
  }

  getWheelhousePath(): string {
    return path.join(this.resourcesDir, 'runtime', 'wheels', this.resolvePlatformDir())
  }

  async hasWheelhouse(): Promise<boolean> {
    try {
      const entries = await fs.readdir(this.getWheelhousePath())
      return entries.some((entry) => entry.endsWith('.whl'))
    } catch {
      return false
    }
  }

  async getRuntimeFingerprint(manifestPath: string): Promise<string> {
    const hash = createHash('sha256')
    hash.update(await fs.readFile(manifestPath))
    const wheelhousePath = this.getWheelhousePath()
    const wheelNames = (await fs.readdir(wheelhousePath))
      .filter((name) => name.endsWith('.whl'))
      .sort()
    for (const wheelName of wheelNames) {
      hash.update(wheelName)
      hash.update(await fs.readFile(path.join(wheelhousePath, wheelName)))
    }
    return `sha256:${hash.digest('hex')}`
  }
}
