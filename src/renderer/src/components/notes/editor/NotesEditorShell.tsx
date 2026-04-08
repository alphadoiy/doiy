import { useMemo, useState, type ReactNode } from 'react'
import { LexicalComposer } from '@lexical/react/LexicalComposer'
import { RichTextPlugin } from '@lexical/react/LexicalRichTextPlugin'
import { ContentEditable } from '@lexical/react/LexicalContentEditable'
import { OnChangePlugin } from '@lexical/react/LexicalOnChangePlugin'
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext'
import { type EditorState } from 'lexical'
import { getToolbarState, createNotesEditorCommands } from './commands'
import { NotesEditorContext } from './context'
import { notesEditorBehaviorPlugins, notesEditorPlugins, notesMarkdownTransformers } from './features'
import { notesEditorTheme, notesEditorNodes } from './theme'
import { CodeLanguageAutoDetectPlugin } from './CodeLanguageAutoDetectPlugin'
import { CodeBlockLanguageMenuPlugin } from './CodeBlockLanguageMenuPlugin'

interface NotesEditorShellProps {
  noteId: string
  initialContent: string // Lexical JSON or empty string
  placeholder?: string
  toolbar?: ReactNode
  onContentChange: (lexicalJson: string) => void // Changed from onMarkdownChange
}

const initialConfig = {
  namespace: 'NotesEditor',
  theme: notesEditorTheme,
  nodes: notesEditorNodes,
  onError: (error: Error) => {
    console.error('[NotesEditor]', error)
  },
}

function NotesEditorRuntime({
  initialContent,
  placeholder = '开始输入内容...',
  toolbar,
  onContentChange,
}: Omit<NotesEditorShellProps, 'noteId'>) {
  const [editor] = useLexicalComposerContext()
  const [toolbarState, setToolbarState] = useState(() => getToolbarState(editor))
  const commands = useMemo(() => createNotesEditorCommands(editor), [editor])

  const { InitialContentPlugin, ToolbarStatePlugin, CodeBlockMarkdownShortcutPlugin, CodeBlockNormalizationPlugin } =
    notesEditorBehaviorPlugins
  const { HistoryPlugin, ListPlugin, LinkPlugin, MarkdownShortcutPlugin, NotesCodeHighlightPlugin } = notesEditorPlugins

  const handleChange = (editorState: EditorState) => {
    const json = JSON.stringify(editorState.toJSON())
    onContentChange(json)
  }

  return (
    <NotesEditorContext.Provider value={{ toolbarState, commands }}>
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
          <ToolbarStatePlugin onToolbarStateChange={setToolbarState} />
          <HistoryPlugin />
          <ListPlugin />
          <LinkPlugin />
          <NotesCodeHighlightPlugin />
          <CodeLanguageAutoDetectPlugin />
          <CodeBlockLanguageMenuPlugin />
          <MarkdownShortcutPlugin transformers={notesMarkdownTransformers} />
          <CodeBlockMarkdownShortcutPlugin />
          <CodeBlockNormalizationPlugin />
          <OnChangePlugin ignoreSelectionChange onChange={handleChange} />
        </div>
      </div>
    </NotesEditorContext.Provider>
  )
}

export function NotesEditorShell({ noteId, ...props }: NotesEditorShellProps) {
  return (
    <LexicalComposer key={noteId} initialConfig={initialConfig}>
      <NotesEditorRuntime {...props} />
    </LexicalComposer>
  )
}
