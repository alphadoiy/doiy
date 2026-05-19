import type { Node as ProseMirrorNode } from 'prosemirror-model'
import { ChangeSet } from 'prosemirror-changeset'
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
  signature: string
}

function getTopLevelRanges(doc: ProseMirrorNode): TopLevelRange[] {
  const ranges: TopLevelRange[] = []
  doc.forEach((node, offset) => {
    ranges.push({
      node,
      from: offset,
      to: offset + node.nodeSize,
      signature: nodeSignature(node),
    })
  })
  return ranges
}

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`

  const record = value as Record<string, unknown>
  return `{${Object.keys(record)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${stableStringify(record[key])}`)
    .join(',')}}`
}

function nodeSignature(node: ProseMirrorNode): string {
  return stableStringify(node.toJSON())
}

function haveSameAttrs(left: ProseMirrorNode, right: ProseMirrorNode): boolean {
  return stableStringify(left.attrs) === stableStringify(right.attrs)
}

function isSimpleTextBlock(node: ProseMirrorNode): boolean {
  return node.isTextblock && ['paragraph', 'heading', 'code_block'].includes(node.type.name)
}

function buildLcsMatchPairs(
  originalRanges: TopLevelRange[],
  modifiedRanges: TopLevelRange[],
): Array<{ originalIndex: number; modifiedIndex: number }> {
  const n = originalRanges.length
  const m = modifiedRanges.length
  const dp: number[][] = Array.from({ length: n + 1 }, () => Array.from({ length: m + 1 }, () => 0))

  for (let i = n - 1; i >= 0; i -= 1) {
    const sigA = originalRanges[i].signature
    for (let j = m - 1; j >= 0; j -= 1) {
      const sigB = modifiedRanges[j].signature
      if (sigA === sigB) dp[i][j] = dp[i + 1][j + 1] + 1
      else dp[i][j] = Math.max(dp[i + 1][j], dp[i][j + 1])
    }
  }

  const pairs: Array<{ originalIndex: number; modifiedIndex: number }> = []
  let i = 0
  let j = 0
  while (i < n && j < m) {
    const sigA = originalRanges[i].signature
    const sigB = modifiedRanges[j].signature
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

function createSuggestion(
  originalDoc: ProseMirrorNode,
  modifiedDoc: ProseMirrorNode,
  originalFrom: number,
  originalTo: number,
  from: number,
  to: number,
): Omit<AiSuggestion, 'id'> | null {
  const deletedText = structuredTextBetween(originalDoc, originalFrom, originalTo)
  const insertedText = structuredTextBetween(modifiedDoc, from, to)
  if (!deletedText && !insertedText) return null
  if (deletedText === insertedText) return null

  return {
    kind: suggestionKind(from, to, originalFrom, originalTo),
    from,
    to,
    originalFrom,
    originalTo,
    insertedText,
    deletedText,
    deletedSlice: sliceContentJson(originalDoc, originalFrom, originalTo),
  }
}

function createLocalTextBlockSuggestions(
  originalDoc: ProseMirrorNode,
  modifiedDoc: ProseMirrorNode,
  originalRange: TopLevelRange,
  modifiedRange: TopLevelRange,
): Array<Omit<AiSuggestion, 'id'>> | null {
  const originalBlock = originalRange.node
  const modifiedBlock = modifiedRange.node
  if (originalBlock.type !== modifiedBlock.type) return null
  if (!haveSameAttrs(originalBlock, modifiedBlock)) return null
  if (!isSimpleTextBlock(originalBlock) || !isSimpleTextBlock(modifiedBlock)) return null

  const localOriginalDoc = notesSchema.nodes.doc.create(null, [originalBlock])
  const localModifiedDoc = notesSchema.nodes.doc.create(null, [modifiedBlock])

  try {
    const transform = new Transform(localOriginalDoc)
    transform.replaceWith(0, localOriginalDoc.content.size, localModifiedDoc.content)

    const changeSet = ChangeSet
      .create(localOriginalDoc)
      .addSteps(transform.doc, transform.mapping.maps, { source: 'ai' })

    const localSuggestions = changeSet.changes
      .map((change) => createSuggestion(
        originalDoc,
        modifiedDoc,
        originalRange.from + change.fromA,
        originalRange.from + change.toA,
        modifiedRange.from + change.fromB,
        modifiedRange.from + change.toB,
      ))
      .filter((suggestion): suggestion is Omit<AiSuggestion, 'id'> => suggestion !== null)

    return localSuggestions.length > 0 ? localSuggestions : null
  } catch {
    return null
  }
}

function canRefineGap(
  originalRanges: TopLevelRange[],
  modifiedRanges: TopLevelRange[],
  originalStartIndex: number,
  originalEndIndex: number,
  modifiedStartIndex: number,
  modifiedEndIndex: number,
): boolean {
  const originalCount = originalEndIndex - originalStartIndex
  const modifiedCount = modifiedEndIndex - modifiedStartIndex
  if (originalCount !== modifiedCount || originalCount === 0) return false

  for (let i = 0; i < originalCount; i += 1) {
    const originalNode = originalRanges[originalStartIndex + i].node
    const modifiedNode = modifiedRanges[modifiedStartIndex + i].node
    if (originalNode.type !== modifiedNode.type) return false
    if (!haveSameAttrs(originalNode, modifiedNode)) return false
    if (!isSimpleTextBlock(originalNode) || !isSimpleTextBlock(modifiedNode)) return false
  }

  return true
}

function createGapSuggestions(
  originalDoc: ProseMirrorNode,
  modifiedDoc: ProseMirrorNode,
  originalRanges: TopLevelRange[],
  modifiedRanges: TopLevelRange[],
  originalStartIndex: number,
  originalEndIndex: number,
  modifiedStartIndex: number,
  modifiedEndIndex: number,
): Array<Omit<AiSuggestion, 'id'>> {
  const originalFrom = rangeStart(originalRanges, originalStartIndex)
  const originalTo = rangeEnd(originalRanges, originalEndIndex)
  const from = rangeStart(modifiedRanges, modifiedStartIndex)
  const to = rangeEnd(modifiedRanges, modifiedEndIndex)

  if (canRefineGap(originalRanges, modifiedRanges, originalStartIndex, originalEndIndex, modifiedStartIndex, modifiedEndIndex)) {
    const refined: Array<Omit<AiSuggestion, 'id'>> = []
    for (let i = 0; i < originalEndIndex - originalStartIndex; i += 1) {
      const originalRange = originalRanges[originalStartIndex + i]
      const modifiedRange = modifiedRanges[modifiedStartIndex + i]
      if (originalRange.node.eq(modifiedRange.node)) continue
      const localSuggestions = createLocalTextBlockSuggestions(originalDoc, modifiedDoc, originalRange, modifiedRange)
      const fallback = createSuggestion(originalDoc, modifiedDoc, originalRange.from, originalRange.to, modifiedRange.from, modifiedRange.to)
      refined.push(...(localSuggestions ?? (fallback ? [fallback] : [])))
    }
    return refined
  }

  const suggestion = createSuggestion(originalDoc, modifiedDoc, originalFrom, originalTo, from, to)
  return suggestion ? [suggestion] : []
}

function normalizeSuggestions(
  suggestions: Array<Omit<AiSuggestion, 'id'>>,
  originalDoc: ProseMirrorNode,
  modifiedDoc: ProseMirrorNode,
): AiSuggestion[] {
  const sorted = suggestions
    .filter((suggestion) => (
      suggestion.originalFrom >= 0 &&
      suggestion.originalTo >= suggestion.originalFrom &&
      suggestion.originalTo <= originalDoc.content.size &&
      suggestion.from >= 0 &&
      suggestion.to >= suggestion.from &&
      suggestion.to <= modifiedDoc.content.size &&
      (suggestion.insertedText || suggestion.deletedText)
    ))
    .sort((left, right) => left.from - right.from || left.to - right.to || left.originalFrom - right.originalFrom)

  const nonOverlapping: Array<Omit<AiSuggestion, 'id'>> = []
  for (const suggestion of sorted) {
    const previous = nonOverlapping[nonOverlapping.length - 1]
    if (previous && suggestion.from < previous.to) continue
    nonOverlapping.push(suggestion)
  }

  return nonOverlapping.map((suggestion, index) => ({
    ...suggestion,
    id: `ai-suggestion-${index}`,
  }))
}

export function createAiSuggestionsFromDocs(
  originalDoc: ProseMirrorNode,
  modifiedDoc: ProseMirrorNode,
): AiSuggestion[] {
  if (originalDoc.eq(modifiedDoc)) return []

  const originalRanges = getTopLevelRanges(originalDoc)
  const modifiedRanges = getTopLevelRanges(modifiedDoc)
  const pairs = buildLcsMatchPairs(originalRanges, modifiedRanges)
  const suggestions: Array<Omit<AiSuggestion, 'id'>> = []
  let cursorA = 0
  let cursorB = 0

  for (const pair of pairs) {
    if (cursorA < pair.originalIndex || cursorB < pair.modifiedIndex) {
      suggestions.push(...createGapSuggestions(
        originalDoc,
        modifiedDoc,
        originalRanges,
        modifiedRanges,
        cursorA,
        pair.originalIndex,
        cursorB,
        pair.modifiedIndex,
      ))
    }
    cursorA = pair.originalIndex + 1
    cursorB = pair.modifiedIndex + 1
  }

  if (cursorA < originalRanges.length || cursorB < modifiedRanges.length) {
    suggestions.push(...createGapSuggestions(
      originalDoc,
      modifiedDoc,
      originalRanges,
      modifiedRanges,
      cursorA,
      originalRanges.length,
      cursorB,
      modifiedRanges.length,
    ))
  }

  return normalizeSuggestions(suggestions, originalDoc, modifiedDoc)
}
