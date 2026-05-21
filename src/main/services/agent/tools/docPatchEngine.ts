import type {
  DiffSummary,
  LocatedRange,
  PatchAnchor,
  PatchOperation,
} from './docEditTypes'

export const MIN_SEARCH_LENGTH = 10

export type SearchResolution =
  | { ok: true; index: number }
  | { ok: false; error: 'too_short'; message: string }
  | { ok: false; error: 'not_found'; message: string; suggestions?: string[] }
  | { ok: false; error: 'ambiguous'; message: string }

export type DocPatchParams = {
  operation: PatchOperation
  anchor: PatchAnchor
  expectedOldText?: string
  newText: string
}

export type DocPatchErrorCode =
  | 'anchor_not_found_or_ambiguous'
  | 'expected_old_text_mismatch'
  | 'rewrite_not_allowed'

export type DocPatchError = {
  code: DocPatchErrorCode
  message: string
  anchor?: PatchAnchor
  targetPreview?: string
}

export type DocPatchResult =
  | {
      ok: true
      markdown: string
      located: LocatedRange | null
    }
  | {
      ok: false
      error: DocPatchError
    }

export function getLines(text: string): string[] {
  return text.split('\n')
}

export function offsetForLine(text: string, line: number): number {
  const safeLine = Math.max(1, Math.floor(line))
  const lines = getLines(text)
  let offset = 0
  for (let i = 0; i < Math.min(safeLine - 1, lines.length); i += 1) {
    offset += lines[i].length + 1
  }
  return offset
}

export function lineForOffset(text: string, offset: number): number {
  return text.slice(0, Math.max(0, offset)).split('\n').length
}

export function previewRange(text: string, start: number, end: number): string {
  return text.slice(start, end).slice(0, 300)
}

export function parseOutline(text: string): Array<{ level: number; title: string; line: number; anchor: string }> {
  return getLines(text)
    .map((line, index) => {
      const match = /^(#{1,6})\s+(.+?)\s*$/.exec(line)
      if (!match) return null
      const title = match[2].trim()
      return {
        level: match[1].length,
        title,
        line: index + 1,
        anchor: `${match[1]} ${title}`,
      }
    })
    .filter((item): item is { level: number; title: string; line: number; anchor: string } => item !== null)
}

export function locateHeadingSection(text: string, heading: string): LocatedRange | null {
  const lines = getLines(text)
  const normalized = heading.replace(/^#{1,6}\s+/, '').trim().toLowerCase()
  let startLine = -1
  let level = 0

  for (let i = 0; i < lines.length; i += 1) {
    const match = /^(#{1,6})\s+(.+?)\s*$/.exec(lines[i])
    if (!match) continue
    const title = match[2].trim().toLowerCase()
    const full = `${match[1]} ${match[2].trim()}`.toLowerCase()
    if (title === normalized || full === heading.trim().toLowerCase()) {
      startLine = i + 1
      level = match[1].length
      break
    }
  }

  if (startLine < 0) return null

  let endLine = lines.length + 1
  for (let i = startLine; i < lines.length; i += 1) {
    const match = /^(#{1,6})\s+/.exec(lines[i])
    if (match && match[1].length <= level) {
      endLine = i + 1
      break
    }
  }

  const start = offsetForLine(text, startLine)
  const end = endLine > lines.length ? text.length : offsetForLine(text, endLine)
  return {
    start,
    end,
    startLine,
    endLine: Math.max(startLine, endLine - 1),
    preview: previewRange(text, start, end),
  }
}

export function locateAnchor(text: string, anchor: PatchAnchor): LocatedRange | null {
  if (anchor.type === 'end') {
    const line = getLines(text).length + 1
    return { start: text.length, end: text.length, startLine: line, endLine: line, preview: '' }
  }

  if (anchor.type === 'line' && anchor.line != null) {
    const lines = getLines(text)
    if (anchor.line < 1 || anchor.line > lines.length + 1) return null
    const start = offsetForLine(text, anchor.line)
    const end = anchor.line > lines.length ? start : start + lines[anchor.line - 1].length
    return {
      start,
      end,
      startLine: anchor.line,
      endLine: anchor.line,
      preview: previewRange(text, start, end),
    }
  }

  if (anchor.type === 'heading' && anchor.value) {
    return locateHeadingSection(text, anchor.value)
  }

  if (anchor.value) {
    const resolution = resolveUniqueSubstring(text, anchor.value)
    if (!resolution.ok) return null
    return {
      start: resolution.index,
      end: resolution.index + anchor.value.length,
      startLine: lineForOffset(text, resolution.index),
      endLine: lineForOffset(text, resolution.index + anchor.value.length),
      preview: previewRange(text, resolution.index, resolution.index + anchor.value.length),
    }
  }

  return null
}

export function buildDiffSummary(before: string, after: string): DiffSummary {
  const beforeLines = getLines(before)
  const afterLines = getLines(after)
  const beforeSet = new Map<string, number>()
  const afterSet = new Map<string, number>()
  for (const line of beforeLines) beforeSet.set(line, (beforeSet.get(line) ?? 0) + 1)
  for (const line of afterLines) afterSet.set(line, (afterSet.get(line) ?? 0) + 1)

  let removedLines = 0
  for (const [line, count] of beforeSet) {
    removedLines += Math.max(0, count - (afterSet.get(line) ?? 0))
  }

  let addedLines = 0
  for (const [line, count] of afterSet) {
    addedLines += Math.max(0, count - (beforeSet.get(line) ?? 0))
  }

  return {
    addedLines,
    removedLines,
    changed: before !== after,
    beforeLineCount: beforeLines.length,
    afterLineCount: afterLines.length,
  }
}

export function findFuzzyMatches(haystack: string, needle: string, maxResults = 3): string[] {
  const needleWords = needle.toLowerCase().split(/\s+/).filter(Boolean)
  if (needleWords.length === 0) return []

  const lines = haystack.split('\n')
  const scored: Array<{ text: string; lineStart: number; score: number }> = []

  const windowSize = needle.split('\n').length
  for (let i = 0; i <= lines.length - windowSize; i += 1) {
    const window = lines.slice(i, i + windowSize).join('\n')
    const windowLower = window.toLowerCase()
    let matchCount = 0
    for (const w of needleWords) {
      if (windowLower.includes(w)) matchCount++
    }
    const score = matchCount / needleWords.length
    if (score >= 0.4) {
      scored.push({ text: window, lineStart: i + 1, score })
    }
  }

  scored.sort((a, b) => b.score - a.score)
  return scored
    .slice(0, maxResults)
    .map((m) => `[Line ${m.lineStart}, ${Math.round(m.score * 100)}% match]:\n${m.text}`)
}

export function resolveUniqueSubstring(haystack: string, needle: string): SearchResolution {
  if (needle.length < MIN_SEARCH_LENGTH) {
    return {
      ok: false,
      error: 'too_short',
      message: `Search string too short (${needle.length} chars, minimum ${MIN_SEARCH_LENGTH}). Include more surrounding context.`,
    }
  }
  const idx = haystack.indexOf(needle)
  if (idx === -1) {
    const suggestions = findFuzzyMatches(haystack, needle)
    return {
      ok: false,
      error: 'not_found',
      message: suggestions.length > 0
        ? 'Exact match not found. Did you mean one of these similar passages? Copy the exact text from below.'
        : 'Exact match not found and no similar text detected. Call doc_read to re-examine the document.',
      suggestions: suggestions.length > 0 ? suggestions : undefined,
    }
  }
  const secondIdx = haystack.indexOf(needle, idx + 1)
  if (secondIdx !== -1) {
    const line1 = haystack.slice(0, idx).split('\n').length
    const line2 = haystack.slice(0, secondIdx).split('\n').length
    return {
      ok: false,
      error: 'ambiguous',
      message: `Search string appears multiple times (first at line ${line1}, again at line ${line2}). Include more surrounding context or use doc_locate.`,
    }
  }
  return { ok: true, index: idx }
}

function isNearRange(index: number, range: LocatedRange, tolerance = 500): boolean {
  return index >= Math.max(0, range.start - tolerance) && index <= range.end + tolerance
}

function distanceToRange(index: number, range: LocatedRange): number {
  if (index >= range.start && index <= range.end) return 0
  return Math.min(Math.abs(index - range.start), Math.abs(index - range.end))
}

export function locateExpectedTextNearAnchor(text: string, expectedText: string, range: LocatedRange): LocatedRange | null {
  const firstIndex = text.indexOf(expectedText)
  if (firstIndex < 0) return null

  let candidateIndex = firstIndex
  let bestIndex: number | null = null
  let bestDistance = Number.POSITIVE_INFINITY

  while (candidateIndex >= 0) {
    if (isNearRange(candidateIndex, range)) {
      const distance = distanceToRange(candidateIndex, range)
      if (distance < bestDistance) {
        bestIndex = candidateIndex
        bestDistance = distance
      }
    }
    candidateIndex = text.indexOf(expectedText, candidateIndex + 1)
  }

  if (bestIndex === null) return null
  return {
    start: bestIndex,
    end: bestIndex + expectedText.length,
    startLine: lineForOffset(text, bestIndex),
    endLine: lineForOffset(text, bestIndex + expectedText.length),
    preview: previewRange(text, bestIndex, bestIndex + expectedText.length),
  }
}

export function applyDocPatch(markdown: string, params: DocPatchParams, options?: { rewriteAllowed?: boolean }): DocPatchResult {
  if (params.operation === 'rewrite') {
    if (!options?.rewriteAllowed) {
      return {
        ok: false,
        error: {
          code: 'rewrite_not_allowed',
          message: 'BLOCKED: rewrite is only allowed for translation or explicit rewrite plans.',
        },
      }
    }
    return { ok: true, markdown: params.newText, located: null }
  }

  if (params.operation === 'append') {
    const separator = markdown.endsWith('\n') ? '\n' : '\n\n'
    return { ok: true, markdown: markdown + separator + params.newText, located: null }
  }

  let located = locateAnchor(markdown, params.anchor)
  if (!located) {
    return {
      ok: false,
      error: {
        code: 'anchor_not_found_or_ambiguous',
        message: `Anchor not found or ambiguous: ${JSON.stringify(params.anchor)}`,
        anchor: params.anchor,
      },
    }
  }

  if (params.expectedOldText && markdown.slice(located.start, located.end) !== params.expectedOldText) {
    const exact = locateExpectedTextNearAnchor(markdown, params.expectedOldText, located)
    if (!exact) {
      return {
        ok: false,
        error: {
          code: 'expected_old_text_mismatch',
          message: 'BLOCKED: expectedOldText does not match the target range and could not be located near the planned anchor.',
          targetPreview: located.preview,
        },
      }
    }
    located = exact
  }

  if (params.operation === 'replace') {
    const before = markdown.slice(0, located.start)
    const after = markdown.slice(located.end)
    return { ok: true, markdown: before + params.newText + after, located }
  }

  if (params.operation === 'insert_before') {
    const before = markdown.slice(0, located.start)
    const after = markdown.slice(located.start)
    const suffix = params.newText.endsWith('\n') || after.startsWith('\n') ? '' : '\n'
    return { ok: true, markdown: before + params.newText + suffix + after, located }
  }

  const before = markdown.slice(0, located.end)
  const after = markdown.slice(located.end)
  const prefix = before.endsWith('\n') || params.newText.startsWith('\n') ? '' : '\n'
  const suffix = params.newText.endsWith('\n') || after.startsWith('\n') ? '' : '\n'
  return { ok: true, markdown: before + prefix + params.newText + suffix + after, located }
}
