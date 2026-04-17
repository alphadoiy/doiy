import { useEffect, useRef } from 'react'
import { LexicalComposer } from '@lexical/react/LexicalComposer'
import { RichTextPlugin } from '@lexical/react/LexicalRichTextPlugin'
import { ContentEditable } from '@lexical/react/LexicalContentEditable'
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext'
import { notesEditorNodes } from '@/shared/editor/config'
import { notesEditorTheme } from '../notes/editor/theme'
import { NotesCodeHighlightPlugin } from '../notes/editor/CodeHighlightPlugin'
import type { CitationFocusTarget } from '../../store'

interface NoteViewerInnerProps {
  content: string
  citationFocus?: CitationFocusTarget | null
  onCitationFocusConsumed?: () => void
}

function NoteViewerInner({ content, citationFocus, onCitationFocusConsumed }: NoteViewerInnerProps) {
  const [editor] = useLexicalComposerContext()
  const rootRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (!content) return
    try {
      const editorState = editor.parseEditorState(content)
      editor.setEditorState(editorState)
    } catch (error) {
      console.warn('[NoteViewer] Failed to parse note content as Lexical JSON:', error)
    }
  }, [editor, content])

  useEffect(() => {
    const rangeSnippet = (() => {
      if (!citationFocus) return ''
      if (typeof citationFocus.startOffset !== 'number' || typeof citationFocus.endOffset !== 'number') return ''
      if (citationFocus.offsetScope !== 'document') return ''
      if (citationFocus.endOffset <= citationFocus.startOffset) return ''
      return content.slice(citationFocus.startOffset, citationFocus.endOffset).trim()
    })()

    if (rangeSnippet) {
      const root = rootRef.current
      if (!root) return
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
    const root = rootRef.current
    if (!root) return
    const compactQuote = citationFocus.quote.trim().slice(0, 48)
    if (!compactQuote) return

    const nodes = Array.from(root.querySelectorAll('*'))
    const target = nodes.find((node) => node.textContent?.includes(compactQuote))
    if (!target) return
    target.scrollIntoView({ behavior: 'smooth', block: 'center' })
    onCitationFocusConsumed?.()
  }, [
    content,
    citationFocus?.nonce,
    citationFocus?.quote,
    citationFocus?.startOffset,
    citationFocus?.endOffset,
    citationFocus?.offsetScope,
    onCitationFocusConsumed,
  ])

  return (
    <div ref={rootRef} className="flex-1 overflow-y-auto">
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
  citationFocus?: CitationFocusTarget | null
  onCitationFocusConsumed?: () => void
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

export default function NoteViewer({ content, citationFocus, onCitationFocusConsumed }: NoteViewerProps) {
  return (
    <LexicalComposer initialConfig={initialConfig}>
      <NoteViewerInner
        content={content}
        citationFocus={citationFocus}
        onCitationFocusConsumed={onCitationFocusConsumed}
      />
    </LexicalComposer>
  )
}
