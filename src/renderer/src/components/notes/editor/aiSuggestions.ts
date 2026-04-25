import type { Node as ProseMirrorNode } from 'prosemirror-model'
import { ChangeSet, simplifyChanges } from 'prosemirror-changeset'
import { Transform } from 'prosemirror-transform'
import type { AiSuggestion } from '../../../store/useAiEditStore'

type PositionMapper = {
  map: (position: number, assoc?: number) => number
}

function textBetween(doc: ProseMirrorNode, from: number, to: number): string {
  if (to <= from) return ''
  return doc.textBetween(from, to, '\n', '￼')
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
      a.deletedText !== b.deletedText
    ) {
      return false
    }
  }

  return true
}

function fallbackSuggestion(originalDoc: ProseMirrorNode, modifiedDoc: ProseMirrorNode): AiSuggestion[] {
  const start = originalDoc.content.findDiffStart(modifiedDoc.content)
  if (start == null) return []

  const end = originalDoc.content.findDiffEnd(modifiedDoc.content)
  const originalTo = end?.a ?? originalDoc.content.size
  const to = end?.b ?? modifiedDoc.content.size

  return [{
    id: 'ai-suggestion-0',
    kind: suggestionKind(start, to, start, originalTo),
    from: start,
    to,
    originalFrom: start,
    originalTo,
    insertedText: textBetween(modifiedDoc, start, to),
    deletedText: textBetween(originalDoc, start, originalTo),
  }]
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
    if (changes.length === 0) return fallbackSuggestion(originalDoc, modifiedDoc)

    return changes.map((change, index) => ({
      id: `ai-suggestion-${index}`,
      kind: suggestionKind(change.fromB, change.toB, change.fromA, change.toA),
      from: change.fromB,
      to: change.toB,
      originalFrom: change.fromA,
      originalTo: change.toA,
      insertedText: textBetween(modifiedDoc, change.fromB, change.toB),
      deletedText: textBetween(originalDoc, change.fromA, change.toA),
    }))
  } catch {
    return fallbackSuggestion(originalDoc, modifiedDoc)
  }
}
