import { Plugin, PluginKey } from 'prosemirror-state'
import { Decoration, DecorationSet, type EditorView } from 'prosemirror-view'
import type { Node as ProseMirrorNode } from 'prosemirror-model'
import { notesSchema } from '@/shared/editor/config'

export interface AnnotationSyncPayload {
  statuses: Map<string, string>
  activeAnnotationId: string | null
}

interface PluginState {
  payload: AnnotationSyncPayload
  decorations: DecorationSet
}

export const annotationDecoPluginKey = new PluginKey<PluginState>('annotation-decoration')

const EMPTY_PAYLOAD: AnnotationSyncPayload = { statuses: new Map(), activeAnnotationId: null }

function buildDecorations(doc: ProseMirrorNode, payload: AnnotationSyncPayload): DecorationSet {
  const decorations: Decoration[] = []
  const annotationType = notesSchema.marks.annotation
  if (!annotationType) return DecorationSet.empty

  doc.descendants((node, pos) => {
    if (!node.isInline) return
    for (const mark of node.marks) {
      if (mark.type !== annotationType) continue
      const ids: string[] = Array.isArray(mark.attrs.ids) ? mark.attrs.ids : []
      if (ids.length === 0) continue

      const matched = ids.find((id) => payload.statuses.has(id)) ?? ids[0] ?? null
      const status = matched ? (payload.statuses.get(matched) ?? 'attached') : 'attached'
      const isActive = payload.activeAnnotationId !== null && ids.includes(payload.activeAnnotationId)

      decorations.push(
        Decoration.inline(pos, pos + node.nodeSize, {
          class: 'notes-annotation-mark',
          'data-annotation-ids': ids.join(','),
          'data-annotation-status': status,
          'data-annotation-state': isActive ? 'active' : 'idle',
        }),
      )
    }
  })

  return DecorationSet.create(doc, decorations)
}

/**
 * Manages annotation highlight decorations and click interactions.
 * Replace syncAnnotationDom + pointerdown DOM handler.
 */
export function createAnnotationDecorationPlugin(
  onAnnotationClick?: (annotationId: string | null) => void,
): Plugin<PluginState> {
  return new Plugin<PluginState>({
    key: annotationDecoPluginKey,
    state: {
      init(_config, state) {
        return {
          payload: EMPTY_PAYLOAD,
          decorations: buildDecorations(state.doc, EMPTY_PAYLOAD),
        }
      },
      apply(tr, prev, _oldState, newState) {
        const meta = tr.getMeta(annotationDecoPluginKey) as AnnotationSyncPayload | undefined
        const payloadChanged = meta !== undefined
        const payload = meta ?? prev.payload

        if (!payloadChanged && !tr.docChanged) return prev

        return {
          payload,
          decorations: buildDecorations(newState.doc, payload),
        }
      },
    },
    props: {
      decorations(state) {
        return annotationDecoPluginKey.getState(state)?.decorations ?? DecorationSet.empty
      },
      handleClick(view: EditorView, _pos, event) {
        if (!onAnnotationClick) return false
        const target = event.target as HTMLElement | null
        const markElement = target?.closest<HTMLElement>('.notes-annotation-mark')
        if (!markElement) return false
        const annotationId = (markElement.dataset.annotationIds ?? '').split(',').find(Boolean) ?? null
        onAnnotationClick(annotationId)
        return false
      },
    },
  })
}
