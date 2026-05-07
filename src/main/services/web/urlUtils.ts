const WEB_URL_PATTERN = /https?:\/\/[^\s)]+/

export function extractFirstAbsoluteUrl(content: string): string | null {
  const match = content.match(WEB_URL_PATTERN)
  return match?.[0] ?? null
}

export function isHttpUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl)
    return parsed.protocol === 'http:' || parsed.protocol === 'https:'
  } catch {
    return false
  }
}

export function normalizeHttpUrl(rawUrl: string): string {
  const parsed = new URL(rawUrl)
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`Unsupported web url protocol: ${parsed.protocol}`)
  }
  return parsed.toString()
}

export function isTwitterUrl(rawUrl: string): boolean {
  try {
    const { hostname } = new URL(rawUrl)
    const host = hostname.toLowerCase()
    return host === 'twitter.com' || host === 'www.twitter.com' || host === 'x.com' || host === 'www.x.com'
  } catch {
    return false
  }
}

export function sanitizeFileName(input: string, fallback = '网页内容'): string {
  const trimmed = input.trim()
  if (!trimmed) return fallback
  return trimmed.replace(/[\\/:*?"<>|]+/g, '_')
}

export function makeWebDocumentNameFromUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl)
    const host = parsed.hostname.replace(/^www\./, '')
    const pathname = parsed.pathname && parsed.pathname !== '/' ? parsed.pathname : ''
    const base = `${host}${pathname}`.replace(/\/+/g, '_')
    const name = sanitizeFileName(base || '网页内容')
    return name.endsWith('.md') ? name : `${name}.md`
  } catch {
    return '网页内容.md'
  }
}
