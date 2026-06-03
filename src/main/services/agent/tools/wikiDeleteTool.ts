import { Type } from '@earendil-works/pi-ai'
import type { AgentTool, AgentToolResult } from '@earendil-works/pi-agent-core'
import { deleteWikiPage, rebuildWikiIndex, sanitizeWikiSlug } from '../../wiki/WikiStorageService'

type WikiDeleteDetails = {
  slug: string
  deleted: boolean
  indexUpdated: boolean
}

export function createWikiDeleteTool(): AgentTool {
  return {
    name: 'wiki_delete',
    label: '删除 Wiki 页面',
    description: 'Delete a wiki page by slug. Reserved pages "index" and "log" cannot be deleted. The wiki index will be rebuilt after deletion.',
    parameters: Type.Object({
      slug: Type.String({ description: 'Wiki page slug to delete (e.g. "rag-vs-wiki").' }),
    }),
    execute: async (_toolCallId, rawParams): Promise<AgentToolResult<WikiDeleteDetails>> => {
      const params = rawParams as { slug: string }
      const slug = String(params.slug ?? '').trim()
      const safeSlug = sanitizeWikiSlug(slug)

      if (!slug) throw new Error('slug 参数不能为空。')
      if (safeSlug === 'index' || safeSlug === 'log') {
        throw new Error('不能删除保留页面：index 或 log。')
      }

      const deleted = deleteWikiPage(safeSlug)
      if (deleted) {
        rebuildWikiIndex()
      }

      const result = {
        slug: safeSlug,
        deleted,
        indexUpdated: deleted,
      }
      const text = deleted
        ? `Wiki 页面已删除：${safeSlug}.md`
        : `Wiki 页面不存在或无法删除：${safeSlug}.md`
      return { content: [{ type: 'text', text }], details: result }
    },
  }
}
