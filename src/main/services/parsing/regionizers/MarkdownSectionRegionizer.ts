import { createHash } from 'node:crypto'
import type { RegionText } from '../../retrieval/types'

function hashContent(text: string): string {
  return createHash('sha256').update(text).digest('hex')
}

function slugifyHeading(input: string): string {
  const slug = input
    .trim()
    .toLowerCase()
    .replace(/[\s_]+/g, '-')
    .replace(/[^\p{L}\p{N}-]+/gu, '')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')

  return slug || 'section'
}

export function splitMarkdownSections(normalizedText: string): RegionText[] {
  if (!normalizedText) return []

  const regions: RegionText[] = []
  const headingSeen = new Map<string, number>()
  const headingRegex = /^#{1,6}\s+(.+)$/gm
  const headings: Array<{ index: number; title: string }> = []

  let match = headingRegex.exec(normalizedText)
  while (match) {
    headings.push({ index: match.index, title: match[1].trim() })
    match = headingRegex.exec(normalizedText)
  }

  const pushRegion = (rawStart: number, rawEnd: number, regionKey: string, sectionTitle?: string) => {
    const raw = normalizedText.slice(rawStart, rawEnd)
    const trimmed = raw.trim()
    if (!trimmed) return
    const leadingTrim = raw.indexOf(trimmed)
    const startOffset = rawStart + Math.max(0, leadingTrim)
    regions.push({
      regionType: 'section',
      regionKey,
      regionHash: hashContent(trimmed),
      text: trimmed,
      regionStartOffset: startOffset,
      sectionTitle,
    })
  }

  if (headings.length === 0) {
    pushRegion(0, normalizedText.length, 'section:root')
    return regions
  }

  if (headings[0].index > 0) {
    pushRegion(0, headings[0].index, 'section:root')
  }

  for (let i = 0; i < headings.length; i += 1) {
    const current = headings[i]
    const next = headings[i + 1]
    const rawStart = current.index
    const rawEnd = next ? next.index : normalizedText.length
    const slug = slugifyHeading(current.title)
    const seen = headingSeen.get(slug) ?? 0
    headingSeen.set(slug, seen + 1)
    const regionKey = `section:${slug}:${seen + 1}`
    pushRegion(rawStart, rawEnd, regionKey, current.title)
  }

  return regions
}

