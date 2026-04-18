import { getLogger } from '../../logging/LoggerService'

const logger = getLogger('parsing.web.negotiation')

const MARKDOWN_CONTENT_TYPES = [
  'text/markdown',
  'text/x-markdown',
  'application/markdown',
]

function isMarkdownContentType(contentType: string | null): boolean {
  if (!contentType) return false
  const lowered = contentType.toLowerCase()
  return MARKDOWN_CONTENT_TYPES.some((type) => lowered.includes(type))
}

export type WebNegotiationResult = {
  markdown: string
  status: number
  contentType: string | null
}

export class WebMarkdownNegotiationParser {
  async parse(url: string, strictContentType = true): Promise<WebNegotiationResult | null> {
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), 12000)

    try {
      const response = await fetch(url, {
        method: 'GET',
        headers: {
          Accept: 'text/markdown',
          'User-Agent': 'Doiy-WebParser/1.0',
        },
        signal: controller.signal,
      })

      if (!response.ok) {
        logger.warn({ url, status: response.status }, 'markdown negotiation failed: non-2xx response')
        return null
      }

      const contentType = response.headers.get('content-type')
      if (strictContentType && !isMarkdownContentType(contentType)) {
        logger.warn({ url, contentType }, 'markdown negotiation failed: unsupported content-type')
        return null
      }

      const markdown = (await response.text()).trim()
      if (!markdown) {
        logger.warn({ url }, 'markdown negotiation failed: empty content')
        return null
      }

      return {
        markdown,
        status: response.status,
        contentType,
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      logger.warn({ url, message }, 'markdown negotiation failed: request error')
      return null
    } finally {
      clearTimeout(timeout)
    }
  }
}

