import { Type } from '@earendil-works/pi-ai'
import type { AgentTool, AgentToolResult } from '@earendil-works/pi-agent-core'
import { listWikiPages } from '../../wiki/WikiStorageService'

type WikiListDetails = {
  pages: Array<{ slug: string; title: string }>
}

/**
 * wiki_list — List all wiki pages with their slugs and titles.
 * Excludes log.md. Returns a summary for the agent to discover existing wiki content.
 */
export function createWikiListTool(): AgentTool {
  return {
    name: 'wiki_list',
    label: '列出 Wiki 页面',
    description: 'List all wiki pages. Returns each page\'s slug (filename), title, and content length. Use this to discover existing wiki content before reading or writing.',
    parameters: Type.Object({}),
    execute: async (_toolCallId): Promise<AgentToolResult<WikiListDetails>> => {
      const pages = listWikiPages()

      const text = pages.length === 0
        ? 'Wiki 为空，尚无任何页面。使用 wiki_write 创建第一个页面。'
        : `共 ${pages.length} 个 wiki 页面：\n\n${pages.map((p) => `- **${p.slug}** — ${p.title} (${p.content.length} chars)`).join('\n')}`

      return { content: [{ type: 'text', text }], details: { pages: pages.map((p) => ({ slug: p.slug, title: p.title })) } }
    },
  }
}
