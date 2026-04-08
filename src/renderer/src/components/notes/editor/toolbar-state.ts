import { useState, useEffect } from 'react'
import { $getSelection, $isRangeSelection, type LexicalEditor } from 'lexical'
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext'
import { normalizeCodeLanguage } from '@/shared/editor/code-languages'
import { $getCodeNodeFromSelection } from './code-block-utils'

export interface ToolbarState {
  isBold: boolean
  isItalic: boolean
  isStrikethrough: boolean
  isCode: boolean
  isInCodeBlock: boolean
  currentCodeLanguage: string
  activeCodeBlockKey: string | null
}

const EMPTY_STATE: ToolbarState = {
  isBold: false,
  isItalic: false,
  isStrikethrough: false,
  isCode: false,
  isInCodeBlock: false,
  currentCodeLanguage: '',
  activeCodeBlockKey: null,
}

function isSameToolbarState(a: ToolbarState, b: ToolbarState): boolean {
  return (
    a.isBold === b.isBold &&
    a.isItalic === b.isItalic &&
    a.isStrikethrough === b.isStrikethrough &&
    a.isCode === b.isCode &&
    a.isInCodeBlock === b.isInCodeBlock &&
    a.currentCodeLanguage === b.currentCodeLanguage &&
    a.activeCodeBlockKey === b.activeCodeBlockKey
  )
}

export function getToolbarState(editor: LexicalEditor): ToolbarState {
  return editor.getEditorState().read(() => {
    const selection = $getSelection()
    if (!$isRangeSelection(selection)) {
      return EMPTY_STATE
    }

    const codeNode = $getCodeNodeFromSelection()

    return {
      isBold: selection.hasFormat('bold'),
      isItalic: selection.hasFormat('italic'),
      isStrikethrough: selection.hasFormat('strikethrough'),
      isCode: selection.hasFormat('code'),
      isInCodeBlock: !!codeNode,
      currentCodeLanguage: normalizeCodeLanguage(codeNode?.getLanguage() ?? ''),
      activeCodeBlockKey: codeNode?.getKey() ?? null,
    }
  })
}

function useSyncedToolbarState(editor: LexicalEditor): ToolbarState {
  const [state, setState] = useState(() => getToolbarState(editor))

  useEffect(() => {
    const syncState = () => {
      setState((prev) => {
        const next = getToolbarState(editor)
        return isSameToolbarState(prev, next) ? prev : next
      })
    }

    syncState()
    return editor.registerUpdateListener(syncState)
  }, [editor])

  return state
}

export function useToolbarState(): ToolbarState {
  const [editor] = useLexicalComposerContext()
  return useSyncedToolbarState(editor)
}
