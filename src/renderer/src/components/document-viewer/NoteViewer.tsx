import { useEffect } from 'react'
import { LexicalComposer } from '@lexical/react/LexicalComposer'
import { RichTextPlugin } from '@lexical/react/LexicalRichTextPlugin'
import { ContentEditable } from '@lexical/react/LexicalContentEditable'
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext'
import { notesEditorNodes } from '@/shared/editor/config'
import { notesEditorTheme } from '../notes/editor/theme'
import { NotesCodeHighlightPlugin } from '../notes/editor/CodeHighlightPlugin'

interface NoteViewerInnerProps {
  content: string
}

function NoteViewerInner({ content }: NoteViewerInnerProps) {
  const [editor] = useLexicalComposerContext()

  useEffect(() => {
    if (!content) return
    try {
      const editorState = editor.parseEditorState(content)
      editor.setEditorState(editorState)
    } catch (error) {
      console.warn('[NoteViewer] Failed to parse note content as Lexical JSON:', error)
    }
  }, [editor, content])

  return (
    <div className="flex-1 overflow-y-auto">
      <div className="max-w-4xl mx-auto py-8 px-6">
        <RichTextPlugin
          contentEditable={
            <ContentEditable className="notes-editor-content outline-none pointer-events-none select-text" />
          }
          placeholder={null}
          ErrorBoundary={({ children }) => <>{children}</>}
        />
        <NotesCodeHighlightPlugin />
      </div>
    </div>
  )
}

interface NoteViewerProps {
  content: string
}

const initialConfig = {
  namespace: 'NoteViewer',
  theme: notesEditorTheme,
  nodes: notesEditorNodes,
  editable: false,
  onError: (error: Error) => {
    console.error('[NoteViewer]', error)
  },
}

export default function NoteViewer({ content }: NoteViewerProps) {
  return (
    <LexicalComposer initialConfig={initialConfig}>
      <NoteViewerInner content={content} />
    </LexicalComposer>
  )
}
