import remarkGfm from 'remark-gfm'
import remarkWikiLink from 'remark-wiki-link'
import type { Options } from 'react-markdown'

const WIKI_LINK_PREFIX = 'wiki:'
const WIKI_LINK_PATH_PREFIX = '/wiki/'
type RemarkPlugins = NonNullable<Options['remarkPlugins']>

const wikiPlugin: RemarkPlugins[number] = [
  remarkWikiLink,
  {
    pageResolver: (pageName: string) => [normalizeWikiSlug(pageName)],
    hrefTemplate: (permalink: string) => `${WIKI_LINK_PATH_PREFIX}${permalink}`,
  },
]

export const wikiRemarkPlugins: RemarkPlugins = [remarkGfm, wikiPlugin]

function normalizeWikiSlug(input: string): string {
  return input
    .trim()
    .toLowerCase()
    .replace(/_/g, '-')
    .replace(/[\\/:*?"<>|]+/g, '-')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
}

export function parseWikiSlugFromHref(href?: string | null): string | null {
  if (!href) return null

  const raw = href.trim()

  if (raw.startsWith(WIKI_LINK_PREFIX)) {
    const slug = normalizeWikiSlug(decodeURIComponent(raw.slice(WIKI_LINK_PREFIX.length)))
    return slug || null
  }

  if (raw.startsWith(WIKI_LINK_PATH_PREFIX)) {
    const slug = normalizeWikiSlug(decodeURIComponent(raw.slice(WIKI_LINK_PATH_PREFIX.length)))
    return slug || null
  }

  if (raw.startsWith('#/page/')) {
    const slug = normalizeWikiSlug(decodeURIComponent(raw.slice('#/page/'.length)))
    return slug || null
  }

  return null
}
