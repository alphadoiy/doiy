import { useEffect, useMemo, useRef, useState } from 'react'
import { type EditorState, TextSelection, type Transaction } from 'prosemirror-state'
import { baseKeymap, setBlockType, toggleMark } from 'prosemirror-commands'
import { history, redo, undo } from 'prosemirror-history'
import { keymap } from 'prosemirror-keymap'
import { inputRules, textblockTypeInputRule, wrappingInputRule } from 'prosemirror-inputrules'
import type { Node as ProseMirrorNode } from 'prosemirror-model'
import { notesSchema, parseNoteContent } from '@/shared/editor/config'
import { useEditorView } from '@/renderer/src/components/notes/editor/hooks/useEditorView'
import { createPlaceholderPlugin } from '@/renderer/src/components/notes/editor/plugins/placeholderPlugin'
import { codeBlockNodeView } from '@/renderer/src/components/notes/editor/nodeviews/CodeBlockView'

interface MarkdownEditorShellProps {
  initialContent: string
  placeholder?: string
  onContentChange: (pmJson: string) => void
}

function createEmptyDoc() {
  return notesSchema.topNodeType.createAndFill() ?? notesSchema.nodes.doc.create(null, [notesSchema.nodes.paragraph.create()])
}

function createMarkdownInputRulesPlugin() {
  return inputRules({
    rules: [
      wrappingInputRule(/^>\s$/, notesSchema.nodes.blockquote),
      textblockTypeInputRule(/^(#{1,3})\s$/, notesSchema.nodes.heading, (match) => ({ level: match[1].length })),
      wrappingInputRule(/^[-*+]\s$/, notesSchema.nodes.bullet_list),
      wrappingInputRule(/^(\d+)\.\s$/, notesSchema.nodes.ordered_list),
      textblockTypeInputRule(/^```([a-zA-Z0-9_-]+)?\s$/, notesSchema.nodes.code_block, (match) => ({ language: match[1] || null })),
    ],
  })
}

function exitCodeBlock(state: EditorState, dispatch?: (tr: Transaction) => void): boolean {
  const { $from } = state.selection
  for (let depth = $from.depth; depth >= 0; depth -= 1) {
    if ($from.node(depth).type === notesSchema.nodes.code_block) {
      if (dispatch) {
        const after = $from.after(depth)
        const paragraph = notesSchema.nodes.paragraph.createAndFill()!
        const tr = state.tr.insert(after, paragraph)
        tr.setSelection(TextSelection.near(tr.doc.resolve(after + 1)))
        dispatch(tr.scrollIntoView())
      }
      return true
    }
  }
  return false
}

function newlineInCodeBlock(state: EditorState, dispatch?: (tr: Transaction) => void): boolean {
  const { $from } = state.selection
  for (let depth = $from.depth; depth >= 0; depth -= 1) {
    if ($from.node(depth).type === notesSchema.nodes.code_block) {
      if (dispatch) {
        dispatch(state.tr.insertText('\n').scrollIntoView())
      }
      return true
    }
  }
  return false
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
    Enter: exitCodeBlock,
    'Shift-Enter': newlineInCodeBlock,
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
    <div className="flex-1 overflow-y-auto relative">
      <div className="max-w-4xl mx-auto py-8 px-6">
        <div ref={contentRef} />
      </div>
    </div>
  )
}
