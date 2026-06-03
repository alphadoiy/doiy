import { Plugin, PluginKey } from 'prosemirror-state'
import { Decoration, DecorationSet } from 'prosemirror-view'
import type { Node as ProseMirrorNode } from 'prosemirror-model'

const placeholderPluginKey = new PluginKey('placeholder')

function docIsEmpty(doc: ProseMirrorNode): boolean {
  if (doc.childCount !== 1) return false
  const child = doc.firstChild
  return child !== null && child.type.name === 'paragraph' && child.content.size === 0
}

export function createPlaceholderPlugin(text: string): Plugin {
  return new Plugin({
    key: placeholderPluginKey,
    state: {
      init(_config, state) {
        return docIsEmpty(state.doc) ? text : null
      },
      apply(tr, value) {
        if (!tr.docChanged && value !== null) return value
        return docIsEmpty(tr.doc) ? text : null
      },
    },
    props: {
      decorations(state) {
        const placeholder = placeholderPluginKey.getState(state) as string | null
        if (!placeholder) return DecorationSet.empty
        return DecorationSet.create(state.doc, [
          Decoration.node(0, state.doc.firstChild!.nodeSize, {
            'data-placeholder': placeholder,
            class: 'pm-placeholder',
          }),
        ])
      },
    },
  })
}
