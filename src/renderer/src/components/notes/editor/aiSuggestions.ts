import type { Node as ProseMirrorNode } from 'prosemirror-model'
import type { AiEditReviewOperation } from '@/shared/ipc'
import { notesSchema, plainTextOrMarkdownToPmJson } from '@/shared/editor/config'
import type { AiSuggestion } from '../../../store/useAiEditStore'

type PositionMapper = {
  map: (position: number, assoc?: number) => number
}

function parseOperationText(markdown: string): string {
  if (!markdown.trim()) return ''
  try {
    const json = JSON.parse(plainTextOrMarkdownToPmJson(markdown))
    const doc = notesSchema.nodeFromJSON(json)
    return doc.textBetween(0, doc.content.size, '\n', '￼').trim()
  } catch {
    return markdown.trim()
  }
}

function sliceContentJson(doc: ProseMirrorNode, from: number, to: number): unknown {
  if (to <= from) return null
  return doc.slice(from, to).content.toJSON()
}

function buildTextOffsetPositionMap(doc: ProseMirrorNode): Map<number, number> {
  const map = new Map<number, number>()
  for (let pos = 0; pos <= doc.content.size; pos += 1) {
    const offset = doc.textBetween(0, pos, '\n', '￼').length
    if (!map.has(offset)) map.set(offset, pos)
  }
  return map
}

function positionForTextOffset(offsetMap: Map<number, number>, offset: number, fallback: number): number {
  if (offsetMap.has(offset)) return offsetMap.get(offset)!
  let nearestOffset = -1
  let nearestPosition = fallback
  for (const [candidateOffset, position] of offsetMap) {
    if (candidateOffset <= offset && candidateOffset > nearestOffset) {
      nearestOffset = candidateOffset
      nearestPosition = position
    }
  }
  return nearestPosition
}

function findTextRange(doc: ProseMirrorNode, needle: string): { from: number; to: number } | null {
  const normalizedNeedle = needle.trim()
  if (!normalizedNeedle) return null

  const fullText = doc.textBetween(0, doc.content.size, '\n', '￼')
  const startOffset = fullText.indexOf(normalizedNeedle)
  if (startOffset < 0) return null

  const offsetMap = buildTextOffsetPositionMap(doc)
  const endOffset = startOffset + normalizedNeedle.length
  return {
    from: positionForTextOffset(offsetMap, startOffset, 0),
    to: positionForTextOffset(offsetMap, endOffset, doc.content.size),
  }
}

function operationKind(operation: AiEditReviewOperation): AiSuggestion['kind'] {
  if (!operation.beforeMarkdown.trim()) return 'insert'
  if (!operation.afterMarkdown.trim()) return 'delete'
  return 'replace'
}

function createSuggestionFromOperation(
  operation: AiEditReviewOperation,
  originalDoc: ProseMirrorNode,
  modifiedDoc: ProseMirrorNode,
): AiSuggestion | null {
  const beforeText = parseOperationText(operation.beforeMarkdown)
  const afterText = parseOperationText(operation.afterMarkdown)
  if (!beforeText && !afterText) return null
  if (beforeText === afterText) return null

  const kind = operationKind(operation)
  const originalRange = beforeText ? findTextRange(originalDoc, beforeText) : null
  const modifiedRange = afterText ? findTextRange(modifiedDoc, afterText) : null

  const originalFrom = originalRange?.from ?? (kind === 'insert' ? originalDoc.content.size : 0)
  const originalTo = originalRange?.to ?? (kind === 'insert' ? originalFrom : originalDoc.content.size)
  const from = modifiedRange?.from ?? (kind === 'delete' ? 0 : modifiedDoc.content.size)
  const to = modifiedRange?.to ?? (kind === 'delete' ? from : modifiedDoc.content.size)

  return {
    id: operation.id,
    kind,
    from,
    to,
    originalFrom,
    originalTo,
    insertedText: afterText,
    deletedText: beforeText,
    deletedSlice: sliceContentJson(originalDoc, originalFrom, originalTo),
  }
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

export function createAiSuggestionsFromOperations(
  operations: AiEditReviewOperation[],
  originalDoc: ProseMirrorNode,
  modifiedDoc: ProseMirrorNode,
): AiSuggestion[] {
  return operations
    .map((operation) => createSuggestionFromOperation(operation, originalDoc, modifiedDoc))
    .filter((suggestion): suggestion is AiSuggestion => suggestion !== null)
    .sort((left, right) => left.from - right.from || left.to - right.to)
}
