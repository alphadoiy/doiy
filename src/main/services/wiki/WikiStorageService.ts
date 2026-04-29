import fs from 'node:fs'
import path from 'node:path'
import type { App } from 'electron'
import { getLogger } from '../logging/LoggerService'

const logger = getLogger('wiki.storage')

export interface WikiPage {
  slug: string       // filename without .md, e.g. 'index', 'rag-vs-wiki'
  title: string      // first heading or slug
  content: string    // full markdown content
  updatedAt: number  // mtime
}

export interface WikiLogRecord {
  kind: 'compile' | 'query' | 'writeback' | 'lint'
  title: string
  runId?: string
  sourceId?: string
  trigger?: string
  status: 'succeeded' | 'skipped' | 'failed'
  pageSlugs?: string[]
  errorCode?: string
}

let wikiDir: string | null = null

/**
 * Initialize the wiki storage directory.
 * Uses the existing `wiki/` folder under userData (shared with AgentRunLogger).
 */
export function initWikiStorage(app: App): string {
  if (wikiDir) return wikiDir

  wikiDir = path.join(app.getPath('userData'), 'wiki')
  fs.mkdirSync(wikiDir, { recursive: true })
  ensureWikiLogFile()
  logger.info({ wikiDir }, 'wiki storage initialized')
  return wikiDir
}

export function getWikiDir(): string {
  if (!wikiDir) throw new Error('Wiki storage not initialized. Call initWikiStorage() first.')
  return wikiDir
}

function getWikiLogPath(): string {
  return path.join(getWikiDir(), 'log.md')
}

function ensureWikiLogFile(): void {
  const logPath = getWikiLogPath()
  if (!fs.existsSync(logPath)) {
    fs.writeFileSync(logPath, '# Doiy Wiki Log\n\n', 'utf-8')
  }
}

/**
 * List all wiki pages (*.md files, excluding log.md).
 */
export function listWikiPages(): WikiPage[] {
  const dir = getWikiDir()
  try {
    const files = fs.readdirSync(dir).filter((f) => f.endsWith('.md') && f !== 'log.md')
    return files.map((filename) => {
      const filePath = path.join(dir, filename)
      const content = fs.readFileSync(filePath, 'utf-8')
      const stat = fs.statSync(filePath)
      const slug = filename.replace(/\.md$/, '')
      const title = extractTitle(content, slug)
      return { slug, title, content, updatedAt: stat.mtimeMs }
    })
  } catch (error) {
    logger.warn({ error: error instanceof Error ? error.message : String(error) }, 'failed to list wiki pages')
    return []
  }
}

export function listWikiContentPages(): WikiPage[] {
  return listWikiPages().filter((page) => page.slug !== 'index')
}

/**
 * Read a single wiki page by slug.
 */
export function readWikiPage(slug: string): WikiPage | null {
  const dir = getWikiDir()
  const safeSlug = sanitizeWikiSlug(slug)
  const filePath = path.join(dir, `${safeSlug}.md`)
  try {
    if (!fs.existsSync(filePath)) return null
    const content = fs.readFileSync(filePath, 'utf-8')
    const stat = fs.statSync(filePath)
    const title = extractTitle(content, safeSlug)
    return { slug: safeSlug, title, content, updatedAt: stat.mtimeMs }
  } catch (error) {
    logger.warn({ slug, error: error instanceof Error ? error.message : String(error) }, 'failed to read wiki page')
    return null
  }
}

/**
 * Write (create or overwrite) a wiki page.
 */
export function writeWikiPage(slug: string, content: string): WikiPage {
  const dir = getWikiDir()
  const safeSlug = sanitizeWikiSlug(slug)
  if (safeSlug === 'log') {
    throw new Error('Cannot write reserved wiki page: log')
  }
  const filePath = path.join(dir, `${safeSlug}.md`)
  const isNew = !fs.existsSync(filePath)

  if (!isNew) {
    const existing = fs.readFileSync(filePath, 'utf-8')
    if (existing === content) {
      const stat = fs.statSync(filePath)
      const title = extractTitle(existing, safeSlug)
      logger.info({ slug: safeSlug, skipped: true, reason: 'content-unchanged' }, 'wiki page write skipped')
      return { slug: safeSlug, title, content: existing, updatedAt: stat.mtimeMs }
    }
  }

  fs.writeFileSync(filePath, content, 'utf-8')
  const stat = fs.statSync(filePath)
  const title = extractTitle(content, safeSlug)

  logger.info({ slug: safeSlug, isNew, contentLength: content.length }, isNew ? 'wiki page created' : 'wiki page updated')

  return { slug: safeSlug, title, content, updatedAt: stat.mtimeMs }
}

/**
 * Delete a wiki page.
 */
export function deleteWikiPage(slug: string): boolean {
  const dir = getWikiDir()
  const safeSlug = sanitizeWikiSlug(slug)
  const filePath = path.join(dir, `${safeSlug}.md`)
  try {
    if (safeSlug === 'log') return false
    if (!fs.existsSync(filePath)) return false
    fs.unlinkSync(filePath)
    logger.info({ slug }, 'wiki page deleted')
    return true
  } catch (error) {
    logger.warn({ slug, error: error instanceof Error ? error.message : String(error) }, 'failed to delete wiki page')
    return false
  }
}

/**
 * Sanitize slug: lowercase, replace spaces and unsafe chars with hyphens.
 */
export function sanitizeWikiSlug(input: string): string {
  return input
    .trim()
    .toLowerCase()
    .replace(/[\\/:*?"<>|]+/g, '-')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    || 'untitled'
}

/**
 * Extract title from first markdown heading, fallback to slug.
 */
function extractTitle(content: string, fallback: string): string {
  const match = content.match(/^#\s+(.+)$/m)
  return match?.[1]?.trim() || fallback
}

function summarizeContent(content: string): string {
  const lines = content
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
  const first = lines.find((line) => !line.startsWith('#'))
  if (!first) return '无摘要'
  return first.length > 120 ? `${first.slice(0, 120)}…` : first
}

export function rebuildWikiIndex(): WikiPage {
  const pages = listWikiContentPages()
  const lines = [
    '# Wiki Index',
    '',
    `更新时间：${new Date().toISOString()}`,
    '',
  ]

  if (pages.length === 0) {
    lines.push('暂无页面。')
  } else {
    for (const page of pages.sort((a, b) => b.updatedAt - a.updatedAt)) {
      lines.push(`- [[${page.slug}]] — ${page.title}：${summarizeContent(page.content)}`)
    }
  }

  return writeWikiPage('index', lines.join('\n'))
}

export function appendWikiLog(record: WikiLogRecord): string {
  ensureWikiLogFile()
  const timestamp = new Date().toISOString()
  const header = `## [${timestamp}] ${record.kind} | ${record.title}`
  const lines = [
    header,
    `- status: ${record.status}`,
    `- runId: ${record.runId ?? '-'}`,
    `- sourceId: ${record.sourceId ?? '-'}`,
    `- trigger: ${record.trigger ?? '-'}`,
    `- pageSlugs: ${(record.pageSlugs ?? []).join(', ') || '-'}`,
    `- errorCode: ${record.errorCode ?? '-'}`,
    '',
  ]
  fs.appendFileSync(getWikiLogPath(), `${lines.join('\n')}\n`, 'utf-8')
  return header
}
