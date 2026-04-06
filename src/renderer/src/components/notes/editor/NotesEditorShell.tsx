import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { LexicalComposer } from '@lexical/react/LexicalComposer'
import { RichTextPlugin } from '@lexical/react/LexicalRichTextPlugin'
import { ContentEditable } from '@lexical/react/LexicalContentEditable'
import { OnChangePlugin } from '@lexical/react/LexicalOnChangePlugin'
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext'
import type { EditorState } from 'lexical'
import { getToolbarState, createNotesEditorCommands } from './commands'
import { NotesEditorContext } from './context'
import { notesEditorPlugins, notesMarkdownTransformers } from './features'
import { notesEditorTheme, notesEditorNodes } from './theme'
import { CodeNode, $isCodeNode } from '@lexical/code'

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

  useEffect(() => {
    // Load initial content (Lexical JSON or empty)
    if (initialContent) {
      try {
        const editorState = editor.parseEditorState(initialContent)
        editor.setEditorState(editorState)
      } catch (error) {
        console.warn('[NotesEditor] Failed to parse initial content, starting empty:', error)
      }
    }

    setToolbarState(getToolbarState(editor))

    return editor.registerUpdateListener(() => {
      setToolbarState(getToolbarState(editor))
    })
  }, [editor])

  useEffect(() => {
    // 【Lexical 标准拦截/净化协议】
    // 注册基于 Lexical AST 规范的 Node 节点转换器，遇到任何 CodeNode 套 CodeNode 行为实时拍扁
    return editor.registerNodeTransform(CodeNode, (codeNode) => {
      const parent = codeNode.getParent()
      // 如果发生 DOM 到 JSON 解析异常，导致老外包内（都是 CodeNode）
      if ($isCodeNode(parent)) {
        // 将内部节点平级提升到上一层
        const children = codeNode.getChildren()
        for (const child of children) {
          codeNode.insertBefore(child)
        }
        // 清除无效的多余皮层
        codeNode.remove()
      }
    })
  }, [editor])

  const handleChange = (editorState: EditorState) => {
    // Export as Lexical JSON
    const json = JSON.stringify(editorState.toJSON())
    onContentChange(json)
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
