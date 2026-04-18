import { getLogger } from '../../logging/LoggerService'
import { TrafilaturaRunner } from '../runners/TrafilaturaRunner'

const logger = getLogger('parsing.web.trafilatura')

export type WebTrafilaturaResult = {
  markdown: string
}

export class WebTrafilaturaParser {
  private readonly runner = new TrafilaturaRunner()

  async parse(url: string): Promise<WebTrafilaturaResult | null> {
    try {
      const result = await this.runner.run(url)
      if (!result.ok || !result.markdown?.trim()) {
        logger.warn({
          url,
          error: result.error,
          message: result.message,
        }, 'trafilatura fallback parse failed')
        return null
      }
      return { markdown: result.markdown }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      logger.warn({ url, message }, 'trafilatura fallback parse error')
      return null
    }
  }
}

