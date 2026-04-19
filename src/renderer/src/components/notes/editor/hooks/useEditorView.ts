import { type RefObject, useEffect, useRef, useState } from 'react'
import { EditorState, type Plugin, type Transaction } from 'prosemirror-state'
import { EditorView } from 'prosemirror-view'
import type { Node as ProseMirrorNode, Schema, Slice } from 'prosemirror-model'
import type { NodeViewConstructor } from 'prosemirror-view'

export interface UseEditorViewConfig {
  schema: Schema
  plugins?: Plugin[]
  doc?: ProseMirrorNode
  editable?: boolean | (() => boolean)
  attributes?: Record<string, string>
  nodeViews?: Record<string, NodeViewConstructor>
  handleKeyDown?: EditorView['props']['handleKeyDown']
  handleClick?: EditorView['props']['handleClick']
  handlePaste?: EditorView['props']['handlePaste']
  transformPastedHTML?: (html: string) => string
  transformPasted?: (slice: Slice) => Slice
}

export interface UseEditorViewResult {
  view: EditorView | null
  editorState: EditorState | null
}

/**
 * Manages ProseMirror EditorView lifecycle with React.
 * `dispatchTransaction` is the single integration point —
 * it applies the transaction and pushes `EditorState` into React state.
 */
export function useEditorView(
  hostRef: RefObject<HTMLElement | null>,
  config: UseEditorViewConfig,
): UseEditorViewResult {
  const [editorState, setEditorState] = useState<EditorState | null>(null)
  const viewRef = useRef<EditorView | null>(null)

  useEffect(() => {
    const host = hostRef.current
    if (!host) return

    const state = EditorState.create({
      schema: config.schema,
      doc: config.doc,
      plugins: config.plugins ?? [],
    })

    const editable = config.editable
    const editableFn = typeof editable === 'function'
      ? editable
      : typeof editable === 'boolean'
        ? () => editable
        : undefined

    const view = new EditorView(host, {
      state,
      attributes: config.attributes,
      editable: editableFn,
      nodeViews: config.nodeViews,
      handleKeyDown: config.handleKeyDown,
      handleClick: config.handleClick,
      handlePaste: config.handlePaste,
      transformPastedHTML: config.transformPastedHTML,
      transformPasted: config.transformPasted,
      dispatchTransaction(transaction: Transaction) {
        const nextState = view.state.apply(transaction)
        view.updateState(nextState)
        setEditorState(nextState)
      },
    })

    viewRef.current = view
    setEditorState(state)

    return () => {
      view.destroy()
      viewRef.current = null
      setEditorState(null)
    }
    // mount-only: config changes are handled via view.setProps or replaceDoc externally
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return { view: viewRef.current, editorState }
}
