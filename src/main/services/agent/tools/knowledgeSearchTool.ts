import { Type } from '@earendil-works/pi-ai'
import type { AgentTool, AgentToolResult } from '@earendil-works/pi-agent-core'
import type { HybridSearchService } from '../../retrieval/HybridSearchService'

export function createKnowledgeSearchTool(getSearchService: () => HybridSearchService): AgentTool {
  return {
    name: 'knowledge_search',
    label: '搜索知识库',
    description: 'Search the knowledge base using hybrid vector + full-text search. Returns relevant document chunks with citations.',
    parameters: Type.Object({
      query: Type.String({ description: 'Search query in natural language.' }),
      topK: Type.Optional(Type.Number({ minimum: 1, maximum: 20, description: 'Max results to return (default 5).' })),
    }),
    execute: async (_toolCallId, rawParams): Promise<AgentToolResult<unknown>> => {
      const params = rawParams as { query: string; topK?: number }
      const searchService = getSearchService()

      const result = await searchService.search({
        question: params.query,
        mode: 'global',
        topK: params.topK ?? 5,
      })

      const summary = result.chunks.slice(0, params.topK ?? 5).map((chunk, i) => ({
        index: i + 1,
        documentName: chunk.documentName,
        page: chunk.page,
        paragraph: chunk.paragraph,
        content: chunk.content.slice(0, 800),
      }))

      const resultPayload = {
        totalResults: result.chunks.length,
        results: summary,
      }

      return {
        content: [{ type: 'text', text: JSON.stringify(resultPayload) }],
        details: resultPayload,
      }
    },
  }
}
