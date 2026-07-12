import { getRuntimeRegistry } from '../../runtime'
import { resolveScriptPath } from '../../runtime/paths'

export type TrafilaturaRunnerResult = {
  ok: boolean
  markdown?: string
  error?: string
  message?: string
  parser?: string
}

export class TrafilaturaRunner {
  private readonly timeoutMs = 45000

  async run(url: string): Promise<TrafilaturaRunnerResult> {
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
