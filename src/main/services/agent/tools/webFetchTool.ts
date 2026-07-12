import { Type } from '@earendil-works/pi-ai'
import type { AgentTool, AgentToolResult } from '@earendil-works/pi-agent-core'

export function createWebFetchTool(): AgentTool {
  return {
    name: 'web_fetch',
    label: 'Fetch Web Page',
    description: 'Fetch a web page over HTTPS and return trimmed plain text.',
    parameters: Type.Object({
      url: Type.String({ description: 'HTTP or HTTPS URL' }),
      maxChars: Type.Optional(Type.Number({ minimum: 500, maximum: 20000 })),
    }),
    execute: async (_toolCallId, rawParams): Promise<AgentToolResult<unknown>> => {
      const params = rawParams as { url: string; maxChars?: number }
      const url = new URL(params.url)
      if (url.protocol !== 'https:' && url.protocol !== 'http:') {
        throw new Error('Only http/https URLs are allowed.')
      }
      let response: Response
      try {
        response = await fetch(url.toString(), {
          method: 'GET',
          headers: { 'User-Agent': 'Doiy-Agent/1.0' },
        })
      } catch (error) {
        const result = {
          ok: false,
          recoverable: true,
          code: 'WEB_FETCH_FAILED',
          url: url.toString(),
          message: error instanceof Error ? error.message : String(error),
          guidance: 'Try another source, use search/discovery tools, or continue with available local/context knowledge instead of retrying the same blocked URL.',
        }
        return {
          content: [{ type: 'text', text: JSON.stringify(result) }],
          details: result,
        }
      }
      if (!response.ok) {
        const result = {
          ok: false,
          recoverable: true,
          code: 'WEB_FETCH_HTTP_ERROR',
          url: url.toString(),
          status: response.status,
          statusText: response.statusText,
          guidance: response.status === 403
            ? 'This site refused automated access. Try another source or continue with available local/context knowledge; do not retry the same blocked URL.'
            : 'The page could not be fetched successfully. Try another source or continue with available local/context knowledge.',
        }
        return {
          content: [{ type: 'text', text: JSON.stringify(result) }],
          details: result,
        }
      }
      const text = await response.text()
      const maxChars = Math.min(20000, Math.max(500, Math.floor(params.maxChars ?? 5000)))

      const result = {
        url: url.toString(),
        status: response.status,
        content: text.slice(0, maxChars),
      }

      return {
        content: [{ type: 'text', text: JSON.stringify(result) }],
        details: result,
      }
    },
  }
}
