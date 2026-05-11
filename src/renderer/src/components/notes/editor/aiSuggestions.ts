import type { Node as ProseMirrorNode } from 'prosemirror-model'
import { ChangeSet, simplifyChanges } from 'prosemirror-changeset'
import { Transform } from 'prosemirror-transform'
import type { AiSuggestion } from '../../../store/useAiEditStore'
import { notesSchema, pmNodeToMarkdown } from '@/shared/editor/config'

type PositionMapper = {
  map: (position: number, assoc?: number) => number
}

function textBetween(doc: ProseMirrorNode, from: number, to: number): string {
  if (to <= from) return ''
  return doc.textBetween(from, to, '\n', '￼')
}

function structuredTextBetween(doc: ProseMirrorNode, from: number, to: number): string {
  if (to <= from) return ''
  const slice = doc.slice(from, to)
  if (!slice.content.childCount) return ''
  try {
    const sliceDoc = notesSchema.nodes.doc.create(null, slice.content)
    return pmNodeToMarkdown(sliceDoc).trim() || textBetween(doc, from, to)
  } catch {
    return textBetween(doc, from, to)
  }
}

function sliceContentJson(doc: ProseMirrorNode, from: number, to: number): unknown {
  if (to <= from) return null
  return doc.slice(from, to).content.toJSON()
}

function suggestionKind(from: number, to: number, originalFrom: number, originalTo: number): AiSuggestion['kind'] {
  if (originalFrom === originalTo) return 'insert'
  if (from === to) return 'delete'
  return 'replace'
}

export function mapAiSuggestions(suggestions: AiSuggestion[], mapping: PositionMapper): AiSuggestion[] {
  return suggestions
    .map((suggestion) => ({
      ...suggestion,
      from: mapping.map(suggestion.from, 1),
      to: mapping.map(suggestion.to, -1),
    }))
    .filter((suggestion) => suggestion.from <= suggestion.to)
}

export function areAiSuggestionsEqual(left: AiSuggestion[], right: AiSuggestion[]): boolean {
  if (left === right) return true
  if (left.length !== right.length) return false

  for (let i = 0; i < left.length; i += 1) {
    const a = left[i]
    const b = right[i]
    if (
      a.id !== b.id ||
      a.kind !== b.kind ||
      a.from !== b.from ||
      a.to !== b.to ||
      a.originalFrom !== b.originalFrom ||
      a.originalTo !== b.originalTo ||
      a.insertedText !== b.insertedText ||
      a.deletedText !== b.deletedText ||
      JSON.stringify(a.deletedSlice ?? null) !== JSON.stringify(b.deletedSlice ?? null)
    ) {
      return false
    }
  }

  return true
}

type TopLevelRange = {
  from: number
  to: number
  node: ProseMirrorNode
}

function getTopLevelRanges(doc: ProseMirrorNode): TopLevelRange[] {
  const ranges: TopLevelRange[] = []
  doc.forEach((node, offset) => {
    ranges.push({
      node,
      from: offset,
      to: offset + node.nodeSize,
    })
  })
  return ranges
}

function nodeSignature(node: ProseMirrorNode): string {
  return JSON.stringify({
    type: node.type.name,
    attrs: node.attrs,
    text: node.textContent,
  })
}

function buildLcsMatchPairs(
  originalRanges: TopLevelRange[],
  modifiedRanges: TopLevelRange[],
): Array<{ originalIndex: number; modifiedIndex: number }> {
  const n = originalRanges.length
  const m = modifiedRanges.length
  const dp: number[][] = Array.from({ length: n + 1 }, () => Array.from({ length: m + 1 }, () => 0))

  for (let i = n - 1; i >= 0; i -= 1) {
    const sigA = nodeSignature(originalRanges[i].node)
    for (let j = m - 1; j >= 0; j -= 1) {
      const sigB = nodeSignature(modifiedRanges[j].node)
      if (sigA === sigB) dp[i][j] = dp[i + 1][j + 1] + 1
      else dp[i][j] = Math.max(dp[i + 1][j], dp[i][j + 1])
    }
  }

  const pairs: Array<{ originalIndex: number; modifiedIndex: number }> = []
  let i = 0
  let j = 0
  while (i < n && j < m) {
    const sigA = nodeSignature(originalRanges[i].node)
    const sigB = nodeSignature(modifiedRanges[j].node)
    if (sigA === sigB) {
      pairs.push({ originalIndex: i, modifiedIndex: j })
      i += 1
      j += 1
      continue
    }
    if (dp[i + 1][j] >= dp[i][j + 1]) i += 1
    else j += 1
  }

  return pairs
}

function rangeStart(ranges: TopLevelRange[], index: number): number {
  if (index < ranges.length) return ranges[index].from
  if (ranges.length === 0) return 0
  return ranges[ranges.length - 1].to
}

function rangeEnd(ranges: TopLevelRange[], index: number): number {
  if (index <= 0) return 0
  return ranges[index - 1].to
}

function createAlignedChunkSuggestions(
  originalDoc: ProseMirrorNode,
  modifiedDoc: ProseMirrorNode,
): AiSuggestion[] | null {
  const originalRanges = getTopLevelRanges(originalDoc)
  const modifiedRanges = getTopLevelRanges(modifiedDoc)
  const pairs = buildLcsMatchPairs(originalRanges, modifiedRanges)
  const suggestions: AiSuggestion[] = []
  let cursorA = 0
  let cursorB = 0

  const pushSuggestion = (fromAIndex: number, toAIndexExclusive: number, fromBIndex: number, toBIndexExclusive: number) => {
    const originalFrom = rangeStart(originalRanges, fromAIndex)
    const originalTo = rangeEnd(originalRanges, toAIndexExclusive)
    const from = rangeStart(modifiedRanges, fromBIndex)
    const to = rangeEnd(modifiedRanges, toBIndexExclusive)
    const deletedText = structuredTextBetween(originalDoc, originalFrom, originalTo)
    const insertedText = structuredTextBetween(modifiedDoc, from, to)
    if (deletedText === insertedText) return
    suggestions.push({
      id: `ai-suggestion-chunk-${suggestions.length}`,
      kind: suggestionKind(from, to, originalFrom, originalTo),
      from,
      to,
      originalFrom,
      originalTo,
      insertedText,
      deletedText,
      deletedSlice: sliceContentJson(originalDoc, originalFrom, originalTo),
    })
  }

  for (const pair of pairs) {
    if (cursorA < pair.originalIndex || cursorB < pair.modifiedIndex) {
      pushSuggestion(cursorA, pair.originalIndex, cursorB, pair.modifiedIndex)
    }
    cursorA = pair.originalIndex + 1
    cursorB = pair.modifiedIndex + 1
  }

  if (cursorA < originalRanges.length || cursorB < modifiedRanges.length) {
    pushSuggestion(cursorA, originalRanges.length, cursorB, modifiedRanges.length)
  }

  return suggestions.length > 0 ? suggestions : null
}

export function createAiSuggestionsFromDocs(
  originalDoc: ProseMirrorNode,
  modifiedDoc: ProseMirrorNode,
): AiSuggestion[] {
  if (originalDoc.eq(modifiedDoc)) return []

  try {
    const transform = new Transform(originalDoc)
    transform.replaceWith(0, originalDoc.content.size, modifiedDoc.content)

    const changeSet = ChangeSet
      .create(originalDoc)
      .addSteps(transform.doc, transform.mapping.maps, { source: 'ai' })

    const changes = simplifyChanges(changeSet.changes, modifiedDoc)
    const generated = changes.map((change, index) => ({
      id: `ai-suggestion-${index}`,
      kind: suggestionKind(change.fromB, change.toB, change.fromA, change.toA),
      from: change.fromB,
      to: change.toB,
      originalFrom: change.fromA,
      originalTo: change.toA,
      insertedText: textBetween(modifiedDoc, change.fromB, change.toB),
      deletedText: structuredTextBetween(originalDoc, change.fromA, change.toA),
      deletedSlice: sliceContentJson(originalDoc, change.fromA, change.toA),
    }))
    if (generated.length > 0) return generated
  } catch {
    // Fall through to block-aligned diff when ChangeSet cannot represent the replacement.
  }

  return createAlignedChunkSuggestions(originalDoc, modifiedDoc) ?? []
}
