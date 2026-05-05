import { useMemo } from 'react'
import type { EditorState } from 'prosemirror-state'
import { notesSchema } from '@/shared/editor/config'
import { normalizeCodeLanguage } from '@/shared/editor/code-languages'
import { useProseMirrorEditorContext } from './prosemirror-context'

export interface ToolbarState {
  isBold: boolean
  isItalic: boolean
  isStrikethrough: boolean
  isCode: boolean
  isLink: boolean
  currentCodeLanguage: string
}

const DEFAULT_TOOLBAR_STATE: ToolbarState = {
  isBold: false,
  isItalic: false,
  isStrikethrough: false,
  isCode: false,
  isLink: false,
  currentCodeLanguage: '',
}

export function deriveToolbarState(state: EditorState | null): ToolbarState {
  if (!state) return DEFAULT_TOOLBAR_STATE

  const { selection } = state
  const marks = state.storedMarks ?? selection.$from.marks()
  const strike = notesSchema.marks.strike

  let currentCodeLanguage = ''
  for (let depth = selection.$from.depth; depth >= 0; depth -= 1) {
    const node = selection.$from.node(depth)
    if (node.type === notesSchema.nodes.code_block) {
      currentCodeLanguage = normalizeCodeLanguage(node.attrs.language ?? '')
      break
    }
  }

  return {
    isBold: marks.some((mark) => mark.type === notesSchema.marks.strong),
    isItalic: marks.some((mark) => mark.type === notesSchema.marks.em),
    isStrikethrough: strike ? marks.some((mark) => mark.type === strike) : false,
    isCode: marks.some((mark) => mark.type === notesSchema.marks.code),
    isLink: marks.some((mark) => mark.type === notesSchema.marks.link),
    currentCodeLanguage,
  }
}

export function useToolbarState(): ToolbarState {
  const { editorState } = useProseMirrorEditorContext()
  return useMemo(() => deriveToolbarState(editorState), [editorState])
}
