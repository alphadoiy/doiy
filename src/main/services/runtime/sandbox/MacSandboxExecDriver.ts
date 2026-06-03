import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import type { RuntimeSandboxContext, RuntimeSandboxDriver, RuntimeSandboxPlan } from './types'

const SANDBOX_EXEC = '/usr/bin/sandbox-exec'

function escapeSandboxLiteral(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')
}

function readableFilter(directory: string): string {
  const escaped = escapeSandboxLiteral(path.resolve(directory))
  return `(literal "${escaped}") (subpath "${escaped}")`
}

function existingDirectories(directories: string[]): string[] {
  return Array.from(new Set(directories.map((directory) => path.resolve(directory))))
    .filter((directory) => fs.existsSync(directory))
}

export class MacSandboxExecDriver implements RuntimeSandboxDriver {
  readonly id = 'macos-sandbox-exec'
  private available: boolean | null = null

  private probe(): boolean {
    if (this.available !== null) return this.available
    if (process.platform !== 'darwin') {
      this.available = false
      return false
    }
    const result = spawnSync(SANDBOX_EXEC, ['-p', '(version 1) (allow default)', '/usr/bin/true'], {
      stdio: 'ignore',
    })
    this.available = !result.error && result.status === 0
    return this.available
  }

  plan(context: RuntimeSandboxContext): RuntimeSandboxPlan | null {
    if (!this.probe()) return null
    const readable = existingDirectories([
      '/System',
      '/usr',
      '/bin',
      '/sbin',
      '/dev',
      '/private/etc',
      '/private/var/db',
      '/Library/Apple',
      path.dirname(process.execPath),
      path.resolve(path.dirname(process.execPath), '..'),
      context.skillRoot,
      context.artifactDir,
      context.tempDir,
      ...(context.runtimeReadRoots ?? []),
    ])
      .map(readableFilter)
      .join(' ')
    const writable = [context.artifactDir, context.tempDir]
      .map(readableFilter)
      .join(' ')
    const profile = [
      '(version 1)',
      '(deny default)',
      '(allow process*)',
      '(allow signal (target self))',
      '(allow file-read-metadata)',
      `(allow file-read* (literal "/") ${readable})`,
      `(allow file-write* ${writable})`,
      '(allow sysctl-read)',
      '(allow mach-lookup)',
      '(deny network*)',
    ].join(' ')
    return {
      boundary: 'macos-sandbox-exec',
      launch: {
        command: SANDBOX_EXEC,
        argsPrefix: ['-p', profile],
      },
      limitations: [],
    }
  }
}
