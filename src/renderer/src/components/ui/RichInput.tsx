import type { MouseEvent, ReactNode } from 'react'
import { useEffect, useMemo, useRef } from 'react'
import { Plugin } from 'prosemirror-state'
import { history, undo, redo } from 'prosemirror-history'
import { keymap } from 'prosemirror-keymap'
import { baseKeymap } from 'prosemirror-commands'
import { schema as basicSchema } from 'prosemirror-schema-basic'
import { Decoration, DecorationSet, type EditorView } from 'prosemirror-view'
import { Schema, type Node as ProseMirrorNode, type NodeSpec } from 'prosemirror-model'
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
  replaceRangeRequest?: { id: number; from: number; to: number; text: string }
  insertTextRequest?: { id: number; text: string }
  mentionTokens?: string[]
  toolbarLeft?: ReactNode
  toolbarRight?: ReactNode
  showToolbar?: boolean
  className?: string
  editorClassName?: string
}

let instanceCounter = 0

const mentionNodeSpec: NodeSpec = {
  inline: true,
  group: 'inline',
  atom: true,
  selectable: false,
  attrs: {
    token: { default: '' },
    label: { default: '' },
  },
  toDOM: (node) => [
    'span',
    {
      'data-rich-input-mention': 'true',
      'data-token': node.attrs.token,
      class: 'rich-input-mention',
    },
    node.attrs.label || node.attrs.token,
  ],
  parseDOM: [{
    tag: 'span[data-rich-input-mention]',
    getAttrs: (dom) => {
      if (!(dom instanceof HTMLElement)) return false
      return {
        token: dom.getAttribute('data-token') ?? dom.textContent ?? '',
        label: dom.textContent ?? dom.getAttribute('data-token') ?? '',
      }
    },
  }],
  leafText: (node) => String(node.attrs.token ?? ''),
}

const richInputSchema = new Schema({
  nodes: basicSchema.spec.nodes.addBefore('text', 'mention', mentionNodeSpec),
  marks: basicSchema.spec.marks,
})

function createInlineContentFromText(text: string, mentionTokens: string[]): ProseMirrorNode[] | undefined {
  if (!text) return undefined
  const mentionType = richInputSchema.nodes.mention
  const normalizedTokens = normalizeMentionTokens(mentionTokens)
  const regexp = normalizedTokens.length > 0
    ? new RegExp(`(${normalizedTokens.map(escapeRegExp).join('|')})`, 'g')
    : null
  const nodes: ProseMirrorNode[] = []
  let cursor = 0

  if (!regexp || !mentionType) {
    return [richInputSchema.text(text)]
  }

  let match: RegExpExecArray | null
  while ((match = regexp.exec(text)) !== null) {
    const token = match[1] ?? ''
    if (match.index > cursor) {
      nodes.push(richInputSchema.text(text.slice(cursor, match.index)))
    }
    nodes.push(mentionType.create({
      token,
      label: token,
    }))
    cursor = match.index + token.length
  }

  if (cursor < text.length) nodes.push(richInputSchema.text(text.slice(cursor)))
  return nodes.length > 0 ? nodes : undefined
}

function createDocFromText(text: string, mentionTokens: string[] = []) {
  const lines = text.split(/\r?\n/)
  const paragraphs = lines.map((line) => richInputSchema.nodes.paragraph.create(null, createInlineContentFromText(line, mentionTokens)))
  return richInputSchema.nodes.doc.create(null, paragraphs)
}

function getTextFromView(view: EditorView): string {
  return view.state.doc.textBetween(0, view.state.doc.content.size, '\n')
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function normalizeMentionTokens(tokens: string[]): string[] {
  return Array.from(new Set(tokens.map((token) => token.trim()).filter(Boolean)))
    .sort((a, b) => b.length - a.length)
}

function createMentionRegExp(tokens: string[]): RegExp | null {
  const normalized = normalizeMentionTokens(tokens)
  if (normalized.length === 0) return null
  return new RegExp(`(^|\\s)(${normalized.map(escapeRegExp).join('|')})(?=\\s|$)`, 'g')
}

function createMentionDecorationPlugin(tokensRef: React.MutableRefObject<string[]>): Plugin {
  return new Plugin({
    props: {
      decorations(state) {
        const regexp = createMentionRegExp(tokensRef.current)
        if (!regexp) return DecorationSet.empty
        const decorations: Decoration[] = []

        state.doc.descendants((node: ProseMirrorNode, pos: number) => {
          if (!node.isText || !node.text) return

          regexp.lastIndex = 0
          let match: RegExpExecArray | null
          while ((match = regexp.exec(node.text)) !== null) {
            const prefix = match[1] ?? ''
            const token = match[2] ?? ''
            const from = pos + match.index + prefix.length
            const to = from + token.length
            decorations.push(Decoration.inline(from, to, {
              class: 'rich-input-mention',
            }))
          }
        })

        return DecorationSet.create(state.doc, decorations)
      },
    },
  })
}

function findAtomicMentionRange(view: EditorView, eventKey: string, tokens: string[]): { from: number; to: number } | null {
  const regexp = createMentionRegExp(tokens)
  if (!regexp) return null
  const selection = view.state.selection
  if (!selection.empty) return null

  const cursor = selection.from
  let range: { from: number; to: number } | null = null

  view.state.doc.descendants((node: ProseMirrorNode, pos: number) => {
    if (range) return false
    if (!node.isText || !node.text) return

    regexp.lastIndex = 0
    let match: RegExpExecArray | null
    while ((match = regexp.exec(node.text)) !== null) {
      const prefix = match[1] ?? ''
      const token = match[2] ?? ''
      const from = pos + match.index + prefix.length
      const to = from + token.length

      if (eventKey === 'Backspace' && cursor > from && cursor <= to + 1) {
        range = { from, to }
        return false
      }
      if (eventKey === 'Delete' && cursor >= from - 1 && cursor < to) {
        range = { from, to }
        return false
      }
    }
  })

  return range
}

function textOffsetToDocPos(doc: ProseMirrorNode, offset: number): number {
  let textOffset = 0
  let docPos = 0
  let found = false

  doc.descendants((node: ProseMirrorNode, pos: number) => {
    if (found) return false
    if (!node.isText || !node.text) return

    const nextOffset = textOffset + node.text.length
    if (offset <= nextOffset) {
      docPos = pos + Math.max(0, offset - textOffset)
      found = true
      return false
    }
    textOffset = nextOffset
  })

  return found ? docPos : doc.content.size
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
  replaceRangeRequest,
  insertTextRequest,
  mentionTokens = [],
  toolbarLeft,
  toolbarRight,
  showToolbar,
  className = '',
  editorClassName = '',
}: RichInputProps) {
  const hostRef = useRef<HTMLDivElement | null>(null)
  const lastReplaceIdRef = useRef<number | null>(null)
  const lastReplaceRangeIdRef = useRef<number | null>(null)
  const lastInsertTextIdRef = useRef<number | null>(null)
  const mentionTokensRef = useRef<string[]>(mentionTokens)
  const onSubmitRef = useRef(onSubmit)
  const onTextChangeRef = useRef(onTextChange)
  mentionTokensRef.current = mentionTokens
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
    createMentionDecorationPlugin(mentionTokensRef),
  ], [placeholder])

  const handleKeyDown = useMemo(() => {
    return ((_view: EditorView, event: KeyboardEvent) => {
      if ((event.key === 'Backspace' || event.key === 'Delete') && !event.isComposing) {
        const range = findAtomicMentionRange(_view, event.key, mentionTokensRef.current)
        if (range) {
          event.preventDefault()
          _view.dispatch(_view.state.tr.delete(range.from, range.to))
          return true
        }
      }

      if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return false
      event.preventDefault()
    const text = getTextFromView(_view)
    onSubmitRef.current?.(text)
      const tr = _view.state.tr.replaceWith(0, _view.state.doc.content.size, createDocFromText('', mentionTokensRef.current).content)
      _view.dispatch(tr)
      return true
    }) as EditorView['props']['handleKeyDown']
  }, [])

  const { view, editorState } = useEditorView(hostRef, {
    schema: richInputSchema,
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

  useEffect(() => {
    if (!view) return
    view.dispatch(view.state.tr.setMeta('mentionTokensChanged', true))
  }, [mentionTokens, view])

  // Handle external text replacement requests
  useEffect(() => {
    if (!replaceTextRequest || !view) return
    if (lastReplaceIdRef.current === replaceTextRequest.id) return

    lastReplaceIdRef.current = replaceTextRequest.id

    const doc = createDocFromText(replaceTextRequest.text, mentionTokensRef.current)
    const tr = view.state.tr.replaceWith(0, view.state.doc.content.size, doc.content)
    view.dispatch(tr)
    view.focus()
  }, [replaceTextRequest, view])

  useEffect(() => {
    if (!replaceRangeRequest || !view) return
    if (lastReplaceRangeIdRef.current === replaceRangeRequest.id) return

    lastReplaceRangeIdRef.current = replaceRangeRequest.id

    const from = textOffsetToDocPos(view.state.doc, replaceRangeRequest.from)
    const to = textOffsetToDocPos(view.state.doc, replaceRangeRequest.to)
    const tr = view.state.tr.insertText(replaceRangeRequest.text, from, to)
    view.dispatch(tr)
    view.focus()
  }, [replaceRangeRequest, view])

  useEffect(() => {
    if (!insertTextRequest || !view) return
    if (lastInsertTextIdRef.current === insertTextRequest.id) return

    lastInsertTextIdRef.current = insertTextRequest.id

    const { from, to } = view.state.selection
    const slice = createDocFromText(insertTextRequest.text, mentionTokensRef.current).slice(0)
    const tr = view.state.tr.replaceRange(from, to, slice)
    view.dispatch(tr)
    view.focus()
  }, [insertTextRequest, view])

  const handleToolbarRightClickCapture = (event: MouseEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement | null
    const submitTrigger = target?.closest('[data-rich-input-submit="true"]')
    if (!submitTrigger) return
    event.preventDefault()

    if (!view) return

    const text = getTextFromView(view)
    onSubmitRef.current?.(text)
    const tr = view.state.tr.replaceWith(0, view.state.doc.content.size, createDocFromText('', mentionTokensRef.current).content)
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
