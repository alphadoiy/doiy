import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { LexicalComposer } from '@lexical/react/LexicalComposer'
import { RichTextPlugin } from '@lexical/react/LexicalRichTextPlugin'
import { ContentEditable } from '@lexical/react/LexicalContentEditable'
import { OnChangePlugin } from '@lexical/react/LexicalOnChangePlugin'
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext'
import type { EditorState } from 'lexical'
import { createNotesEditorCommands, getToolbarState } from './commands'
import { NotesEditorContext } from './context'
import { notesEditorPlugins, notesMarkdownTransformers } from './features'
import { exportEditorToMarkdown, importMarkdownToEditor } from './markdown'
import { notesEditorNodes, notesEditorTheme } from './theme'

interface NotesEditorShellProps {
  noteId: string
  initialMarkdown: string
  placeholder?: string
  toolbar?: ReactNode
  onMarkdownChange: (markdown: string) => void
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
  initialMarkdown,
  placeholder = '开始输入内容...',
  toolbar,
  onMarkdownChange,
}: Omit<NotesEditorShellProps, 'noteId'>) {
  const [editor] = useLexicalComposerContext()
  const [toolbarState, setToolbarState] = useState(() => getToolbarState(editor))
  const commands = useMemo(() => createNotesEditorCommands(editor), [editor])

  useEffect(() => {
    editor.update(() => {
      importMarkdownToEditor(initialMarkdown)
    })

    setToolbarState(getToolbarState(editor))

    return editor.registerUpdateListener(() => {
      setToolbarState(getToolbarState(editor))
    })
  }, [editor])

  const handleChange = (editorState: EditorState) => {
    editorState.read(() => {
      onMarkdownChange(exportEditorToMarkdown(editorState))
    })
  }

  const { HistoryPlugin, ListPlugin, LinkPlugin, MarkdownShortcutPlugin } = notesEditorPlugins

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
          <HistoryPlugin />
          <ListPlugin />
          <LinkPlugin />
          <MarkdownShortcutPlugin transformers={notesMarkdownTransformers} />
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
