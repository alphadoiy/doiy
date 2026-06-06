import fs from 'node:fs/promises'
import path from 'node:path'
import { createHash } from 'node:crypto'

type RuntimeFingerprintCache = {
  key: string
  fingerprint: string
}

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

  private getFingerprintCachePath(): string {
    return path.join(this.userDataDir, 'runtime', 'wheelhouse-fingerprint-cache.json')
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
    const wheelhousePath = this.getWheelhousePath()
    const manifestStat = await fs.stat(manifestPath)
    const wheelNames = (await fs.readdir(wheelhousePath))
      .filter((name) => name.endsWith('.whl'))
      .sort()
    const wheelStats = await Promise.all(wheelNames.map(async (wheelName) => {
      const stat = await fs.stat(path.join(wheelhousePath, wheelName))
      return `${wheelName}:${stat.size}:${stat.mtimeMs}`
    }))
    const cacheKey = createHash('sha256')
      .update(`${manifestPath}:${manifestStat.size}:${manifestStat.mtimeMs}`)
      .update(wheelStats.join('\n'))
      .digest('hex')

    try {
      const cache = JSON.parse(await fs.readFile(this.getFingerprintCachePath(), 'utf8')) as RuntimeFingerprintCache
      if (cache.key === cacheKey && cache.fingerprint) return cache.fingerprint
    } catch { /* cache miss */ }

    const hash = createHash('sha256')
    hash.update(await fs.readFile(manifestPath))
    for (const wheelName of wheelNames) {
      hash.update(wheelName)
      hash.update(await fs.readFile(path.join(wheelhousePath, wheelName)))
    }
    const fingerprint = `sha256:${hash.digest('hex')}`
    await fs.mkdir(path.dirname(this.getFingerprintCachePath()), { recursive: true })
    await fs.writeFile(this.getFingerprintCachePath(), `${JSON.stringify({ key: cacheKey, fingerprint }, null, 2)}\n`, 'utf8')
    return fingerprint
  }
}
