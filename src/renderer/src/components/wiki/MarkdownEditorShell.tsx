import { useEffect, useMemo, useRef, useState } from 'react'
import { TextSelection } from 'prosemirror-state'
import { baseKeymap, setBlockType, toggleMark } from 'prosemirror-commands'
import { history, redo, undo } from 'prosemirror-history'
import { keymap } from 'prosemirror-keymap'
import type { Node as ProseMirrorNode } from 'prosemirror-model'
import { notesSchema, parseNoteContent } from '@/shared/editor/config'
import { useEditorView } from '@/renderer/src/components/notes/editor/hooks/useEditorView'
import { createPlaceholderPlugin } from '@/renderer/src/components/notes/editor/plugins/placeholderPlugin'
import { codeBlockNodeView } from '@/renderer/src/components/notes/editor/nodeviews/CodeBlockView'
import { createListKeymapPlugin } from '@/renderer/src/components/notes/editor/plugins/listKeymapPlugin'
import { createMarkdownInputRulesPlugin } from '@/renderer/src/components/notes/editor/plugins/markdownInputRulesPlugin'
import { createBlockKeymapPlugin } from '@/renderer/src/components/notes/editor/plugins/blockKeymapPlugin'

interface MarkdownEditorShellProps {
  initialContent: string
  placeholder?: string
  onContentChange: (pmJson: string) => void
}

function createEmptyDoc() {
  return notesSchema.topNodeType.createAndFill() ?? notesSchema.nodes.doc.create(null, [notesSchema.nodes.paragraph.create()])
}

function createKeymapPlugin() {
  return keymap({
    'Mod-z': undo,
    'Mod-y': redo,
    'Mod-Shift-z': redo,
    'Mod-b': toggleMark(notesSchema.marks.strong),
    'Mod-i': toggleMark(notesSchema.marks.em),
    'Mod-`': toggleMark(notesSchema.marks.code),
    'Shift-Ctrl-7': setBlockType(notesSchema.nodes.code_block),
  })
}

export default function MarkdownEditorShell({
  initialContent,
  placeholder = '开始输入内容...',
  onContentChange,
}: MarkdownEditorShellProps) {
  const contentRef = useRef<HTMLDivElement | null>(null)
  const onContentChangeRef = useRef(onContentChange)
  onContentChangeRef.current = onContentChange

  const [mountDoc] = useState(() => {
    const parsed = parseNoteContent(initialContent)
    return parsed.ok ? parsed.doc : createEmptyDoc()
  })
  const lastSerializedContentRef = useRef(JSON.stringify(mountDoc.toJSON()))
  const prevDocRef = useRef<ProseMirrorNode>(mountDoc)

  const plugins = useMemo(() => [
    history(),
    createMarkdownInputRulesPlugin(),
    createListKeymapPlugin(),
    createBlockKeymapPlugin(),
    createKeymapPlugin(),
    keymap(baseKeymap),
    createPlaceholderPlugin(placeholder),
  ], [placeholder])

  const nodeViews = useMemo(() => ({
    code_block: codeBlockNodeView,
  }), [])

  const { view, editorState } = useEditorView(contentRef, {
    schema: notesSchema,
    plugins,
    doc: mountDoc,
    attributes: { class: 'notes-editor-content outline-none min-h-[500px]' },
    nodeViews,
  })

  useEffect(() => {
    if (!editorState || !view) return

    if (editorState.doc !== prevDocRef.current) {
      prevDocRef.current = editorState.doc
      const serialized = JSON.stringify(editorState.doc.toJSON())
      if (serialized !== lastSerializedContentRef.current) {
        lastSerializedContentRef.current = serialized
        onContentChangeRef.current(serialized)
      }
    }
  }, [editorState, view])

  useEffect(() => {
    if (!view) return

    const parsed = parseNoteContent(initialContent)
    const nextDoc = parsed.ok ? parsed.doc : createEmptyDoc()
    const nextSerialized = JSON.stringify(nextDoc.toJSON())
    const currentSerialized = JSON.stringify(view.state.doc.toJSON())
    lastSerializedContentRef.current = nextSerialized

    if (currentSerialized !== nextSerialized) {
      let tr = view.state.tr.replaceWith(0, view.state.doc.content.size, nextDoc.content)
      tr = tr.setSelection(TextSelection.atStart(tr.doc)).setMeta('addToHistory', false)
      view.dispatch(tr)
    }
  }, [initialContent, view])

  return (
    <div className="doiy-scrollbar-stable relative flex-1 overflow-y-auto">
      <div className="notes-editor-page">
        <div ref={contentRef} />
      </div>
    </div>
  )
}
