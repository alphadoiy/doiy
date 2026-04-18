import { spawn } from 'node:child_process'
import path from 'node:path'

export type TrafilaturaRunnerResult = {
  ok: boolean
  markdown?: string
  error?: string
  message?: string
  parser?: string
}

export class TrafilaturaRunner {
  private readonly condaEnvName = 'doiy-web-parser'
  private readonly timeoutMs = 45000

  async run(url: string): Promise<TrafilaturaRunnerResult> {
    const scriptPath = path.resolve(process.cwd(), 'scripts/python/trafilatura_runner.py')

    return new Promise<TrafilaturaRunnerResult>((resolve, reject) => {
      const child = spawn(
        'conda',
        ['run', '-n', this.condaEnvName, 'python', scriptPath, url],
        {
          stdio: ['ignore', 'pipe', 'pipe'],
        },
      )

      let stdout = ''
      let stderr = ''

      const timeout = setTimeout(() => {
        child.kill('SIGKILL')
        reject(new Error('ERR_WEB_PARSE_TIMEOUT'))
      }, this.timeoutMs)

      child.stdout.on('data', (chunk) => {
        stdout += chunk.toString()
      })

      child.stderr.on('data', (chunk) => {
        stderr += chunk.toString()
      })

      child.on('error', (error) => {
        clearTimeout(timeout)
        reject(error)
      })

      child.on('close', (code) => {
        clearTimeout(timeout)

        const lines = stdout
          .split('\n')
          .map((line) => line.trim())
          .filter(Boolean)
        const lastLine = lines[lines.length - 1] ?? ''

        if (!lastLine) {
          if (code === 0) {
            resolve({ ok: false, error: 'ERR_WEB_FALLBACK_PARSE_FAILED', message: 'EMPTY_RUNNER_OUTPUT' })
            return
          }
          resolve({
            ok: false,
            error: 'ERR_WEB_FALLBACK_PARSE_FAILED',
            message: stderr || `RUNNER_EXIT_${code ?? -1}`,
          })
          return
        }

        try {
          const parsed = JSON.parse(lastLine) as TrafilaturaRunnerResult
          resolve(parsed)
        } catch {
          resolve({
            ok: false,
            error: 'ERR_WEB_FALLBACK_PARSE_FAILED',
            message: `INVALID_RUNNER_JSON: ${lastLine.slice(0, 300)}`,
          })
        }
      })
    })
  }
}
