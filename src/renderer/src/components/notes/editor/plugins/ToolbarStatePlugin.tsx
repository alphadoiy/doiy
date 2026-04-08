import { useEffect } from 'react'
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext'
import { getToolbarState } from '../commands'
import type { NotesEditorToolbarState } from '../context'

interface ToolbarStatePluginProps {
  onToolbarStateChange: (state: NotesEditorToolbarState) => void
}

export function ToolbarStatePlugin({ onToolbarStateChange }: ToolbarStatePluginProps) {
  const [editor] = useLexicalComposerContext()

  useEffect(() => {
    onToolbarStateChange(getToolbarState(editor))

    return editor.registerUpdateListener(() => {
      onToolbarStateChange(getToolbarState(editor))
    })
  }, [editor, onToolbarStateChange])

  return null
}
