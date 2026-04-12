import { type ReactNode, useCallback, useRef } from 'react'
import { LexicalComposer } from '@lexical/react/LexicalComposer'
import { RichTextPlugin } from '@lexical/react/LexicalRichTextPlugin'
import { ContentEditable } from '@lexical/react/LexicalContentEditable'
import { OnChangePlugin } from '@lexical/react/LexicalOnChangePlugin'
import { HistoryPlugin } from '@lexical/react/LexicalHistoryPlugin'
import { ListPlugin } from '@lexical/react/LexicalListPlugin'
import { LinkPlugin } from '@lexical/react/LexicalLinkPlugin'
import { MarkdownShortcutPlugin } from '@lexical/react/LexicalMarkdownShortcutPlugin'
import { type EditorState } from 'lexical'
import { notesEditorNodes, notesMarkdownTransformers } from '@/shared/editor/config'
import { notesEditorTheme } from './theme'
import { NotesCodeHighlightPlugin } from './CodeHighlightPlugin'
import { CodeLanguageAutoDetectPlugin } from './CodeLanguageAutoDetectPlugin'
import { CodeBlockLanguageMenuPlugin } from './CodeBlockLanguageMenuPlugin'
import { InitialContentPlugin } from './InitialContentPlugin'
import { CodeBlockMarkdownShortcutPlugin, CodeBlockNormalizationPlugin } from './CodeBlockBehaviorPlugins'
import { AnnotationAnchorPlugin } from './plugins/annotations/AnnotationAnchorPlugin'
import { AnnotationInteractionPlugin } from './plugins/annotations/AnnotationInteractionPlugin'
import { AnnotationSyncPlugin } from './plugins/annotations/AnnotationSyncPlugin'

interface NotesEditorShellProps {
  noteId: string
  initialContent: string
  placeholder?: string
  toolbar?: ReactNode
  onContentChange: (lexicalJson: string) => void
}

const initialConfig = {
  namespace: 'NotesEditor',
  theme: notesEditorTheme,
  nodes: notesEditorNodes,
  onError: (error: Error) => {
    console.error('[NotesEditor]', error)
  },
}

function useDedupedContentChange(onContentChange: (lexicalJson: string) => void) {
  const lastSerializedContentRef = useRef('')

  return useCallback(
    (editorState: EditorState) => {
      const json = JSON.stringify(editorState.toJSON())
      if (json === lastSerializedContentRef.current) {
        return
      }

      lastSerializedContentRef.current = json
      onContentChange(json)
    },
    [onContentChange],
  )
}

function NotesEditorRuntime({
  noteId,
  initialContent,
  placeholder = '开始输入内容...',
  toolbar,
  onContentChange,
}: NotesEditorShellProps) {
  const handleChange = useDedupedContentChange(onContentChange)

  return (
    <>
      {toolbar}
      <div className="flex-1 overflow-y-auto">
        <div className="max-w-4xl mx-auto py-8 px-6">
          <div className="relative">
            <RichTextPlugin
              contentEditable={<ContentEditable className="notes-editor-content outline-none min-h-[500px]" />}
              placeholder={
                <div className="absolute top-0 left-0 text-[var(--on-surface-variant)] opacity-40 pointer-events-none">
                  {placeholder}
                </div>
              }
              ErrorBoundary={({ children }) => <>{children}</>}
            />
          </div>
          <InitialContentPlugin initialContent={initialContent} />
          <HistoryPlugin />
          <ListPlugin />
          <LinkPlugin />
          <NotesCodeHighlightPlugin />
          <CodeLanguageAutoDetectPlugin />
          <CodeBlockLanguageMenuPlugin />
          <MarkdownShortcutPlugin transformers={notesMarkdownTransformers} />
          <CodeBlockMarkdownShortcutPlugin />
          <CodeBlockNormalizationPlugin />
          <AnnotationAnchorPlugin noteId={noteId} />
          <AnnotationInteractionPlugin noteId={noteId} />
          <AnnotationSyncPlugin noteId={noteId} />
          <OnChangePlugin ignoreSelectionChange onChange={handleChange} />
        </div>
      </div>
    </>
  )
}

export function NotesEditorShell({ noteId, ...props }: NotesEditorShellProps) {
  return (
    <LexicalComposer key={noteId} initialConfig={initialConfig}>
      <NotesEditorRuntime noteId={noteId} {...props} />
    </LexicalComposer>
  )
}
