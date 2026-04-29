import { getLogger } from '../../logging/LoggerService'
import { getRuntimeRegistry } from '../../runtime'
import { resolveScriptPath } from '../../runtime/paths'

const logger = getLogger('parsing.runner.trafilatura')

export type TrafilaturaRunnerResult = {
  ok: boolean
  markdown?: string
  error?: string
  message?: string
  parser?: string
}

/**
 * Packages installed into the default Python venv on first use.
 */
const REQUIRED_PACKAGES = ['trafilatura>=2.0.0']

export class TrafilaturaRunner {
  private readonly timeoutMs = 45000

  /**
   * Whether the venv has already been provisioned in this process lifetime.
   * We only need to run the provision check once per session.
   */
  private static provisionedThisSession = false

  /**
   * Ensure that a Python venv with trafilatura is available.
   *
   * On first invocation within a session this calls `RuntimeRegistry.provision()`
   * which creates the venv (if absent) and installs / upgrades the required packages.
   * Subsequent calls are no-ops.
   */
  private async ensureProvisioned(): Promise<void> {
    if (TrafilaturaRunner.provisionedThisSession) return

    const registry = getRuntimeRegistry()

    try {
      const result = await registry.provision('python', {
        strategy: 'venv',
        packages: REQUIRED_PACKAGES,
      })
      if (!result.success) {
        logger.warn({ error: result.error }, 'trafilatura venv provision failed — will attempt run with system python')
      } else {
        logger.info({ runtimePath: result.runtimePath }, 'trafilatura venv provisioned')
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      logger.warn({ message }, 'trafilatura venv provision threw — will attempt run with system python')
    }

    TrafilaturaRunner.provisionedThisSession = true
  }

  async run(url: string): Promise<TrafilaturaRunnerResult> {
    await this.ensureProvisioned()

    const scriptPath = resolveScriptPath('python', 'trafilatura_runner.py')

    let execResult
    try {
      execResult = await getRuntimeRegistry().execute('python.core', {
        mode: 'file',
        content: scriptPath,
        args: [url],
        timeoutMs: this.timeoutMs,
      })
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      return {
        ok: false,
        error: 'ERR_WEB_FALLBACK_PARSE_FAILED',
        message,
      }
    }

    if (execResult.exitCode !== 0) {
      return {
        ok: false,
        error: 'ERR_WEB_FALLBACK_PARSE_FAILED',
        message: execResult.stderr || `RUNNER_EXIT_${execResult.exitCode}`,
      }
    }

    const lines = execResult.stdout
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
    const lastLine = lines[lines.length - 1] ?? ''

    if (!lastLine) {
      return {
        ok: false,
        error: 'ERR_WEB_FALLBACK_PARSE_FAILED',
        message: 'EMPTY_RUNNER_OUTPUT',
      }
    }

    try {
      const parsed = JSON.parse(lastLine) as TrafilaturaRunnerResult
      return parsed
    } catch {
      return {
        ok: false,
        error: 'ERR_WEB_FALLBACK_PARSE_FAILED',
        message: `INVALID_RUNNER_JSON: ${lastLine.slice(0, 300)}`,
      }
    }
  }
}
