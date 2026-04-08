import { useEffect } from 'react'
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext'

interface InitialContentPluginProps {
  initialContent: string
}

export function InitialContentPlugin({ initialContent }: InitialContentPluginProps) {
  const [editor] = useLexicalComposerContext()

  useEffect(() => {
    if (!initialContent) {
      return
    }

    try {
      const editorState = editor.parseEditorState(initialContent)
      editor.setEditorState(editorState)
    } catch (error) {
      console.warn('[NotesEditor] Failed to parse initial content, starting empty:', error)
    }
    // 当前 editor 实例只在挂载时 hydration 一次；note 切换依赖 LexicalComposer key={noteId} 重新挂载。
    // 不要把 initialContent 放进依赖里，否则每次 onChange 回流的新 JSON 都会重新灌入编辑器并打断焦点/输入。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor])

  return null
}
