import { useEffect } from 'react'
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext'
import { PrismTokenizer, registerCodeHighlighting } from '@lexical/code'

export function NotesCodeHighlightPlugin() {
  const [editor] = useLexicalComposerContext()

  useEffect(() => {
    return registerCodeHighlighting(editor, PrismTokenizer)
  }, [editor])

  return null
}
