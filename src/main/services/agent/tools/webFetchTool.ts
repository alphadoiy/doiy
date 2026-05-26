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
    execute: async (_toolCallId, rawParams): Promise<AgentToolResult<any>> => {
      const params = rawParams as { url: string; maxChars?: number }
      const url = new URL(params.url)
      if (url.protocol !== 'https:' && url.protocol !== 'http:') {
        throw new Error('Only http/https URLs are allowed.')
      }
      const response = await fetch(url.toString(), {
        method: 'GET',
        headers: { 'User-Agent': 'Doiy-Agent/1.0' },
      })
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`)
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
