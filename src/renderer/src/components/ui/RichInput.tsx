import type { MouseEvent, ReactNode } from 'react'
import { useEffect, useMemo, useRef } from 'react'
import { history, undo, redo } from 'prosemirror-history'
import { keymap } from 'prosemirror-keymap'
import { baseKeymap } from 'prosemirror-commands'
import { schema as basicSchema } from 'prosemirror-schema-basic'
import type { EditorView } from 'prosemirror-view'
import { useEditorView } from '../notes/editor/hooks/useEditorView'
import { createPlaceholderPlugin } from '../notes/editor/plugins/placeholderPlugin'

export interface RichInputProps {
  placeholder?: string
  minHeight?: number
  maxHeight?: number
  fontSize?: string
  paddingX?: string
  paddingTop?: string
  paddingBottom?: string
  autoFocus?: boolean
  onSubmit?: (text: string) => void
  onTextChange?: (text: string) => void
  replaceTextRequest?: { id: number; text: string }
  toolbarLeft?: ReactNode
  toolbarRight?: ReactNode
  showToolbar?: boolean
  className?: string
  editorClassName?: string
}

let instanceCounter = 0

function createDocFromText(text: string) {
  const lines = text.split(/\r?\n/)
  const paragraphs = lines.map((line) => basicSchema.nodes.paragraph.create(null, line ? basicSchema.text(line) : undefined))
  return basicSchema.nodes.doc.create(null, paragraphs)
}

function getTextFromView(view: EditorView): string {
  return view.state.doc.textBetween(0, view.state.doc.content.size, '\n')
}

export default function RichInput({
  placeholder = '输入内容...',
  minHeight = 40,
  maxHeight = 200,
  fontSize = '14px',
  paddingX = '16px',
  paddingTop = '12px',
  paddingBottom = '8px',
  autoFocus = false,
  onSubmit,
  onTextChange,
  replaceTextRequest,
  toolbarLeft,
  toolbarRight,
  showToolbar,
  className = '',
  editorClassName = '',
}: RichInputProps) {
  const hostRef = useRef<HTMLDivElement | null>(null)
  const lastReplaceIdRef = useRef<number | null>(null)
  const onSubmitRef = useRef(onSubmit)
  const onTextChangeRef = useRef(onTextChange)
  onSubmitRef.current = onSubmit
  onTextChangeRef.current = onTextChange

  const hasToolbar = showToolbar ?? (toolbarLeft != null || toolbarRight != null)

  const namespace = useMemo(() => `RichInput-${instanceCounter++}`, [])

  const plugins = useMemo(() => [
    history(),
    keymap({
      'Mod-z': undo,
      'Mod-y': redo,
      'Mod-Shift-z': redo,
    }),
    keymap(baseKeymap),
    createPlaceholderPlugin(placeholder),
  ], [placeholder])

  const handleKeyDown = useMemo(() => {
    return ((_view: EditorView, event: KeyboardEvent) => {
      if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return false
      event.preventDefault()
      const text = getTextFromView(_view)
      onSubmitRef.current?.(text)
      const tr = _view.state.tr.replaceWith(0, _view.state.doc.content.size, createDocFromText('').content)
      _view.dispatch(tr)
      return true
    }) as EditorView['props']['handleKeyDown']
  }, [])

  const { view, editorState } = useEditorView(hostRef, {
    schema: basicSchema,
    plugins,
    attributes: {
      class: 'rich-input-content',
      'data-rich-input-namespace': namespace,
    },
    handleKeyDown,
  })

  // Track text changes via editorState
  useEffect(() => {
    if (!editorState || !view) return
    onTextChangeRef.current?.(getTextFromView(view))
  }, [editorState, view])

  // Auto-focus on mount
  useEffect(() => {
    if (autoFocus && view) view.focus()
  }, [autoFocus, view])

  // Handle external text replacement requests
  useEffect(() => {
    if (!replaceTextRequest || !view) return
    if (lastReplaceIdRef.current === replaceTextRequest.id) return

    lastReplaceIdRef.current = replaceTextRequest.id

    const doc = createDocFromText(replaceTextRequest.text)
    const tr = view.state.tr.replaceWith(0, view.state.doc.content.size, doc.content)
    view.dispatch(tr)
    view.focus()
  }, [replaceTextRequest, view])

  const handleToolbarRightClickCapture = (event: MouseEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement | null
    const submitTrigger = target?.closest('[data-rich-input-submit="true"]')
    if (!submitTrigger) return
    event.preventDefault()

    if (!view) return

    const text = getTextFromView(view)
    onSubmitRef.current?.(text)
    const tr = view.state.tr.replaceWith(0, view.state.doc.content.size, createDocFromText('').content)
    view.dispatch(tr)
  }

  return (
    <div className={`rich-input ${className}`}>
      <div className={`rich-input-editor ${editorClassName}`} style={{ minHeight, maxHeight }}>
        <div ref={hostRef} style={{ fontSize, paddingLeft: paddingX, paddingRight: paddingX, paddingTop, paddingBottom, minHeight }} />
      </div>

      {hasToolbar && (
        <div className="rich-input-toolbar">
          <div className="rich-input-toolbar-left">{toolbarLeft}</div>
          <div className="rich-input-toolbar-right" onClickCapture={handleToolbarRightClickCapture}>
            {toolbarRight}
          </div>
        </div>
      )}
    </div>
  )
}
