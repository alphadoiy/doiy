import { useEffect, useMemo, useRef } from 'react'
import { parseNoteContent, pmJsonToMarkdown, notesSchema } from '@/shared/editor/config'
import { getLogger } from '../../lib/logger'
import { useEditorView } from '../notes/editor/hooks/useEditorView'
import { codeBlockNodeView } from '../notes/editor/nodeviews/CodeBlockView'
import type { CitationFocusTarget } from '../../store'

const logger = getLogger('notes.viewer')

interface NoteViewerProps {
  content: string
  citationFocus?: CitationFocusTarget | null
  onCitationFocusConsumed?: () => void
}

export default function NoteViewer({ content, citationFocus, onCitationFocusConsumed }: NoteViewerProps) {
  const rootRef = useRef<HTMLDivElement | null>(null)
  const editorHostRef = useRef<HTMLDivElement | null>(null)

  const parseResult = useMemo(() => {
    const parsed = parseNoteContent(content)
    if (parsed.ok) {
      logger.debug({ contentLen: content.length, nodeSize: parsed.doc.nodeSize }, 'createDoc ok')
    }
    return parsed
  }, [content])

  const markdownForOffsets = useMemo(() => {
    if (!parseResult.ok) return ''
    return pmJsonToMarkdown(parseResult.normalizedJson)
  }, [parseResult])

  const nodeViews = useMemo(() => ({
    code_block: codeBlockNodeView,
  }), [])

  const { view } = useEditorView(editorHostRef, {
    schema: notesSchema,
    doc: parseResult.ok ? parseResult.doc : undefined,
    editable: false,
    attributes: {
      class: 'notes-editor-content outline-none pointer-events-none select-text min-h-[500px]',
    },
    nodeViews,
  })

  // Replace doc when content changes
  useEffect(() => {
    if (!view || !parseResult.ok) return
    const currentSerialized = JSON.stringify(view.state.doc.toJSON())
    const nextSerialized = JSON.stringify(parseResult.doc.toJSON())
    if (currentSerialized !== nextSerialized) {
      const tr = view.state.tr
        .replaceWith(0, view.state.doc.content.size, parseResult.doc.content)
        .setMeta('addToHistory', false)
      view.dispatch(tr)
    }
  }, [view, parseResult])

  useEffect(() => {
    const rangeSnippet = (() => {
      if (!citationFocus) return ''
      if (typeof citationFocus.startOffset !== 'number' || typeof citationFocus.endOffset !== 'number') return ''
      if (citationFocus.offsetScope !== 'document') return ''
      if (citationFocus.endOffset <= citationFocus.startOffset) return ''
      return markdownForOffsets.slice(citationFocus.startOffset, citationFocus.endOffset).trim()
    })()

    const root = rootRef.current
    if (!root) return

    if (rangeSnippet) {
      const compactSnippet = rangeSnippet
        .replace(/[`*_#[\]()>!-]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 48)
      if (compactSnippet) {
        const nodes = Array.from(root.querySelectorAll('*'))
        const target = nodes.find((node) => node.textContent?.replace(/\s+/g, ' ').includes(compactSnippet))
        if (target) {
          target.scrollIntoView({ behavior: 'smooth', block: 'center' })
          onCitationFocusConsumed?.()
          return
        }
      }
    }

    if (!citationFocus?.quote) return
    const compactQuote = citationFocus.quote.trim().slice(0, 48)
    if (!compactQuote) return

    const nodes = Array.from(root.querySelectorAll('*'))
    const target = nodes.find((node) => node.textContent?.includes(compactQuote))
    if (!target) return

    target.scrollIntoView({ behavior: 'smooth', block: 'center' })
    onCitationFocusConsumed?.()
  }, [
    markdownForOffsets,
    citationFocus,
    citationFocus?.nonce,
    citationFocus?.quote,
    citationFocus?.startOffset,
    citationFocus?.endOffset,
    citationFocus?.offsetScope,
    citationFocus,
    onCitationFocusConsumed,
  ])

  return (
    <div ref={rootRef} className="doiy-scrollbar-stable flex-1 overflow-y-auto">
      <div className="notes-editor-page">
        {parseResult.ok ? (
          <div ref={editorHostRef} />
        ) : (
          <div className="rounded-lg border border-[var(--kb-danger-fg)]/25 bg-[var(--kb-danger-bg)] p-4 text-sm text-[var(--kb-danger-fg)]">
            当前笔记无法渲染：{parseResult.error.message}
          </div>
        )}
      </div>
    </div>
  )
}
