import { Plugin, PluginKey } from 'prosemirror-state'
import { Decoration, DecorationSet } from 'prosemirror-view'

export interface AiDiffHunk {
  id: string
  type: 'insert' | 'delete'
  from: number
  to: number
  text: string
}

export interface AiDiffSyncPayload {
  hunks: AiDiffHunk[]
  isReviewing: boolean
}

interface AiDiffPluginState {
  payload: AiDiffSyncPayload
  decorations: DecorationSet
}

export const aiDiffPluginKey = new PluginKey<AiDiffPluginState>('ai-diff')

const EMPTY_PAYLOAD: AiDiffSyncPayload = { hunks: [], isReviewing: false }

function createDeletionWidget(text: string): HTMLElement {
  const span = document.createElement('span')
  span.className = 'ai-diff-delete'
  span.textContent = text
  return span
}

/**
 * Maps markdown character offsets from the diff to ProseMirror document positions.
 *
 * The diff is computed on markdown strings, but decorations need PM positions.
 * We walk the document and build a mapping from "plain text offset" to PM position.
 */
function buildTextOffsetMap(doc: import('prosemirror-model').Node): { posAt: (offset: number) => number; totalLength: number } {
  const entries: Array<{ textOffset: number; pmPos: number }> = []
  let textOffset = 0

  doc.descendants((node, pos) => {
    if (node.isText && node.text) {
      entries.push({ textOffset, pmPos: pos })
      textOffset += node.text.length
    } else if (node.isBlock && entries.length > 0) {
      textOffset += 1
    }
    return true
  })

  const totalLength = textOffset

  function posAt(offset: number): number {
    if (entries.length === 0) return 0
    let best = entries[0]
    for (const entry of entries) {
      if (entry.textOffset <= offset) {
        best = entry
      } else {
        break
      }
    }
    const localOffset = offset - best.textOffset
    return best.pmPos + localOffset
  }

  return { posAt, totalLength }
}

function buildDecorations(
  doc: import('prosemirror-model').Node,
  payload: AiDiffSyncPayload,
): DecorationSet {
  if (!payload.isReviewing || payload.hunks.length === 0) {
    return DecorationSet.empty
  }

  const decorations: Decoration[] = []
  const offsetMap = buildTextOffsetMap(doc)

  for (const hunk of payload.hunks) {
    if (hunk.type === 'insert') {
      const from = offsetMap.posAt(hunk.from)
      const to = offsetMap.posAt(hunk.to)
      if (from < to) {
        decorations.push(
          Decoration.inline(from, to, { class: 'ai-diff-insert' }),
        )
      }
    } else if (hunk.type === 'delete') {
      const pos = offsetMap.posAt(hunk.from)
      decorations.push(
        Decoration.widget(pos, () => createDeletionWidget(hunk.text), {
          side: -1,
          key: hunk.id,
        }),
      )
    }
  }

  return DecorationSet.create(doc, decorations)
}

export function createAiDiffPlugin(): Plugin<AiDiffPluginState> {
  return new Plugin<AiDiffPluginState>({
    key: aiDiffPluginKey,
    state: {
      init(_config, state) {
        return {
          payload: EMPTY_PAYLOAD,
          decorations: DecorationSet.empty,
        }
      },
      apply(tr, prev, _oldState, newState) {
        const meta = tr.getMeta(aiDiffPluginKey) as AiDiffSyncPayload | undefined
        const payloadChanged = meta !== undefined
        const payload = meta ?? prev.payload

        if (!payloadChanged && !tr.docChanged) return prev

        if (payloadChanged || tr.docChanged) {
          return {
            payload,
            decorations: buildDecorations(newState.doc, payload),
          }
        }

        return prev
      },
    },
    props: {
      decorations(state) {
        return aiDiffPluginKey.getState(state)?.decorations ?? DecorationSet.empty
      },
    },
  })
}
