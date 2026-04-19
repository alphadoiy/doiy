import { createContext, useContext } from 'react'
import type { EditorState } from 'prosemirror-state'
import type { EditorView } from 'prosemirror-view'
import type { CreateAnnotationIntent } from './plugins/annotations/types'

export interface ProseMirrorEditorContextValue {
  view: EditorView | null
  editorState: EditorState | null
  isReadOnly: boolean
  editorError: string | null
  onCreateAnnotation: (payload?: CreateAnnotationIntent) => void
}

const ProseMirrorEditorContext = createContext<ProseMirrorEditorContextValue>({
  view: null,
  editorState: null,
  isReadOnly: false,
  editorError: null,
  onCreateAnnotation: () => {},
})

export const ProseMirrorEditorProvider = ProseMirrorEditorContext.Provider

export function useProseMirrorEditorContext(): ProseMirrorEditorContextValue {
  return useContext(ProseMirrorEditorContext)
}
