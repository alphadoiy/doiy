const ANGLED_HTML_TAG_RE = /<\/?\s*([a-z][a-z0-9:-]*)(?:\s+[^<>]*)?\s*\/?>/gi
const BARE_HTML_TAG_RE = /^\/?\s*([a-z][a-z0-9:-]*)\s*$/i
const FENCE_RE = /^\s{0,3}(`{3,}|~{3,})/

const MARKUP_ONLY_TAGS = new Set([
  'a',
  'article',
  'aside',
  'blockquote',
  'body',
  'br',
  'caption',
  'code',
  'dd',
  'details',
  'div',
  'dl',
  'dt',
  'em',
  'figcaption',
  'figure',
  'footer',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'head',
  'header',
  'hr',
  'html',
  'li',
  'main',
  'nav',
  'ol',
  'p',
  'pre',
  'section',
  'span',
  'strong',
  'summary',
  'table',
  'tbody',
  'td',
  'tfoot',
  'th',
  'thead',
  'title',
  'tr',
  'ul',
])

const BARE_MARKUP_ONLY_TAGS = new Set([
  'article',
  'aside',
  'blockquote',
  'body',
  'caption',
  'details',
  'div',
  'figcaption',
  'figure',
  'footer',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'head',
  'header',
  'html',
  'li',
  'main',
  'nav',
  'ol',
  'section',
  'span',
  'summary',
  'table',
  'tbody',
  'td',
  'tfoot',
  'th',
  'thead',
  'title',
  'tr',
  'ul',
])

function isFenceBoundary(line: string): boolean {
  return FENCE_RE.test(line)
}

function isAngledMarkupOnlyLine(line: string): boolean {
  const trimmed = line.trim()
  if (!trimmed.includes('<') || !trimmed.includes('>')) return false

  ANGLED_HTML_TAG_RE.lastIndex = 0
  let cursor = 0
  let matched = false
  let match: RegExpExecArray | null

  while ((match = ANGLED_HTML_TAG_RE.exec(trimmed)) !== null) {
    if (trimmed.slice(cursor, match.index).trim().length > 0) return false

    const tagName = match[1]?.toLowerCase()
    if (!tagName || !MARKUP_ONLY_TAGS.has(tagName)) return false

    matched = true
    cursor = ANGLED_HTML_TAG_RE.lastIndex
  }

  return matched && trimmed.slice(cursor).trim().length === 0
}

function isBareMarkupOnlyLine(line: string): boolean {
  const trimmed = line.trim()
  if (!trimmed) return false
  if (trimmed.includes('<') || trimmed.includes('>') || trimmed.includes('`')) return false

  const match = trimmed.match(BARE_HTML_TAG_RE)
  const tagName = match?.[1]?.toLowerCase()
  return Boolean(tagName && BARE_MARKUP_ONLY_TAGS.has(tagName))
}

function isMarkupOnlyLine(line: string): boolean {
  return isAngledMarkupOnlyLine(line) || isBareMarkupOnlyLine(line)
}

export function normalizeStreamingMarkdownText(text: string): string {
  if (!text) return ''

  const newline = text.includes('\r\n') ? '\r\n' : '\n'
  const lines = text.split(/\r?\n/)
  const nextLines: string[] = []
  let inFence = false

  for (const line of lines) {
    if (isFenceBoundary(line)) {
      nextLines.push(line)
      inFence = !inFence
      continue
    }

    if (!inFence && isMarkupOnlyLine(line)) {
      continue
    }

    nextLines.push(line)
  }

  return nextLines.join(newline)
}

export function isStreamingMarkdownTextArtifact(text: string): boolean {
  return Boolean(text.trim()) && normalizeStreamingMarkdownText(text).trim().length === 0
}
