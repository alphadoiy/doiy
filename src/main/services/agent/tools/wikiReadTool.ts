import { Type } from '@earendil-works/pi-ai'
import type { AgentTool, AgentToolResult } from '@earendil-works/pi-agent-core'
import { readWikiPage } from '../../wiki/WikiStorageService'

type WikiReadDetails =
  | { found: false; slug: string }
  | { found: true; slug: string; title: string }

export function createWikiReadTool(): AgentTool {
  return {
    name: 'wiki_read',
    label: '读取 Wiki 页面',
    description: 'Read a wiki page by its slug (filename without .md). Returns the full markdown content. Use wiki_list first to discover available pages.',
    parameters: Type.Object({
      slug: Type.String({ description: 'The wiki page slug (e.g. "index", "rag-vs-wiki"). Use wiki_list to find available slugs.' }),
    }),
    execute: async (_toolCallId, rawParams): Promise<AgentToolResult<WikiReadDetails>> => {
      const params = rawParams as { slug: string }
      const slug = String(params.slug ?? '').trim()
      if (!slug) throw new Error('slug 参数不能为空。')

      const page = readWikiPage(slug)
      if (!page) {
        const text = `Wiki 页面 "${slug}" 不存在。使用 wiki_list 查看可用页面，或使用 wiki_write 创建。`
        return { content: [{ type: 'text', text }], details: { found: false, slug } }
      }

      return { content: [{ type: 'text', text: page.content }], details: { found: true, slug: page.slug, title: page.title } }
    },
  }
}
