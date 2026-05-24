import { Type } from '@mariozechner/pi-ai'
import type { AgentTool, AgentToolResult } from '@mariozechner/pi-agent-core'
import { getMemoryService, type MemoryLayer } from '../../memory'

type MemorySearchDetails = {
  results: Array<{
    id: string
    layer: MemoryLayer
    title: string
    body: string
    tags: string[]
    confidence: number
    score: number
  }>
}

export function createMemorySearchTool(): AgentTool {
  return {
    name: 'memory_search',
    label: '搜索记忆',
    description: 'Search persistent Doiy memory items. Use this for user preferences, project decisions, and durable context.',
    parameters: Type.Object({
      query: Type.String({ description: 'Natural language memory query.' }),
      topK: Type.Optional(Type.Number({ minimum: 1, maximum: 10, description: 'Max results to return. Default 5.' })),
    }),
    execute: async (_toolCallId, rawParams): Promise<AgentToolResult<MemorySearchDetails>> => {
      const params = rawParams as { query: string; topK?: number }
      const results = getMemoryService().search(String(params.query ?? ''), { topK: params.topK ?? 5 })
      const details: MemorySearchDetails = {
        results: results.map(({ item, score }) => ({
          id: item.id,
          layer: item.layer,
          title: item.title,
          body: item.body.slice(0, 800),
          tags: item.tags,
          confidence: item.confidence,
          score,
        })),
      }
      return {
        content: [{ type: 'text', text: JSON.stringify(details) }],
        details,
      }
    },
  }
}
