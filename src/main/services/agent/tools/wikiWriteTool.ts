import { Type } from '@earendil-works/pi-ai'
import type { AgentTool, AgentToolResult } from '@earendil-works/pi-agent-core'
import { sanitizeWikiSlug, writeWikiPage } from '../../wiki/WikiStorageService'

type WikiWriteDetails = {
  slug: string
  title: string
  contentLength: number
}

export function createWikiWriteTool(): AgentTool {
  return {
    name: 'wiki_write',
    label: '写入 Wiki 页面',
    description: 'Create or update a wiki page. Provide a slug (filename) and full markdown content. The page is saved as wiki/<slug>.md. Always update the "index" page to keep the wiki directory current.',
    parameters: Type.Object({
      slug: Type.String({ description: 'Wiki page slug — lowercase with hyphens (e.g. "index", "rag-vs-wiki"). "log" is reserved.' }),
      content: Type.String({ description: 'Full markdown content. Should start with a # heading. Use [[slug]] notation for cross-references.' }),
    }),
    execute: async (_toolCallId, rawParams): Promise<AgentToolResult<WikiWriteDetails>> => {
      const params = rawParams as { slug: string; content: string }
      const slug = String(params.slug ?? '').trim()
      const content = String(params.content ?? '').trim()
      const safeSlug = sanitizeWikiSlug(slug)

      if (!slug) throw new Error('slug 参数不能为空。')
      if (!content) throw new Error('content 参数不能为空。')
      if (safeSlug === 'log') throw new Error('不能写入 log 页面，该页面由系统维护。')
      if (safeSlug !== 'index' && !/(来源|依据|待验证|source|evidence)/i.test(content)) {
        throw new Error('Wiki 内容必须包含“来源/依据”或“待验证”信息，以保持可追溯。')
      }

      const page = writeWikiPage(slug, content)
      const result = { slug: page.slug, title: page.title, contentLength: page.content.length }
      const text = `Wiki 页面已保存：${page.slug}.md（${page.content.length} 字符）`
      return { content: [{ type: 'text', text }], details: result }
    },
  }
}
