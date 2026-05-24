import type { ChatModelMessage } from '../chat/pipelines/types'
import { getLogger } from '../logging/LoggerService'
import { listWikiContentPages, readWikiPage, type WikiPage } from './WikiStorageService'

const logger = getLogger('wiki.recall')
const MAX_SUMMARY_CHARS = 520

export type WikiRecallResult = {
  summary: string
  pages: Array<{ slug: string; title: string; score: number }>
}

function tokenize(value: string): string[] {
  return value
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]+/gu, ' ')
    .split(/\s+/)
    .map((term) => term.trim())
    .filter((term) => term.length >= 2)
    .slice(0, 80)
}

function scorePage(page: WikiPage, terms: Set<string>): number {
  if (terms.size === 0) return 0
  const title = page.title.toLowerCase()
  const content = page.content.toLowerCase()
  let score = 0
  for (const term of terms) {
    if (title.includes(term)) score += 4
    if (content.includes(term)) score += 1
  }
  return score / Math.max(6, terms.size)
}

function summarizePage(page: WikiPage): string {
  const lines = page.content
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#'))
  const first = lines.slice(0, 3).join(' ')
  return first.length > 180 ? `${first.slice(0, 180)}...` : first
}

export class WikiRecallService {
  recall(input: { question: string; contextMessages: ChatModelMessage[]; maxSummaryChars?: number }): WikiRecallResult {
    const index = readWikiPage('index')
    const pages = listWikiContentPages()
    if (pages.length === 0) return { summary: '', pages: [] }

    const terms = new Set(tokenize([
      input.question,
      ...input.contextMessages.slice(-4).map((message) => message.content),
    ].join('\n')))

    const ranked = pages
      .map((page) => ({ page, score: scorePage(page, terms) }))
      .filter((item) => item.score > 0.25)
      .sort((a, b) => b.score - a.score)
      .slice(0, 3)

    if (ranked.length === 0) {
      logger.debug({ pageCount: pages.length }, 'wiki recall skipped')
      return { summary: '', pages: [] }
    }

    const summaryLines = [
      index?.content.trim()
        ? `索引摘要：${index.content.replace(/\s+/g, ' ').slice(0, 180)}`
        : '',
      ...ranked.map(({ page }) => `- [[${page.slug}]] ${page.title}: ${summarizePage(page)}`),
    ].filter(Boolean)

    const maxSummaryChars = Math.max(160, Math.min(input.maxSummaryChars ?? MAX_SUMMARY_CHARS, 1000))
    const summary = summaryLines.join('\n').slice(0, maxSummaryChars)
    logger.info({ pageCount: ranked.length, summaryLength: summary.length }, 'wiki recall completed')
    return {
      summary,
      pages: ranked.map(({ page, score }) => ({ slug: page.slug, title: page.title, score })),
    }
  }
}

let singleton: WikiRecallService | null = null

export function getWikiRecallService(): WikiRecallService {
  if (!singleton) singleton = new WikiRecallService()
  return singleton
}
