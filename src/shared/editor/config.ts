/**
 * Shared Lexical editor configuration for both main and renderer processes.
 *
 * Used by:
 * - Renderer: NotesEditorShell for interactive editing
 * - Main: ThumbnailService for Lexical → Markdown conversion
 */

import { createEditor } from 'lexical'
import { HeadingNode, QuoteNode } from '@lexical/rich-text'
import { ListNode, ListItemNode } from '@lexical/list'
import { CodeNode, CodeHighlightNode } from '@lexical/code'
import { LinkNode } from '@lexical/link'
import { MarkNode } from '@lexical/mark'
import { TRANSFORMERS, $convertFromMarkdownString, $convertToMarkdownString } from '@lexical/markdown'
import type { Transformer } from '@lexical/markdown'
import type { Klass, LexicalNode, LexicalNodeReplacement } from 'lexical'
import { NotesCodeNode } from './NotesCodeNode'

/**
 * Lexical nodes used in notes editor.
 * Required for creating editor instances in both processes.
 */
export const notesEditorNodes: Array<Klass<LexicalNode> | LexicalNodeReplacement> = [
  HeadingNode,
  QuoteNode,
  ListNode,
  ListItemNode,
  {
    replace: CodeNode,
    with: (node) => {
      const codeNode = node as CodeNode
      return new NotesCodeNode(codeNode.getLanguage(), codeNode.getTheme())
    },
    withKlass: NotesCodeNode,
  },
  NotesCodeNode,
  CodeHighlightNode,
  LinkNode,
  MarkNode,
]

/**
 * Markdown transformers for bidirectional conversion.
 * Uses Lexical's built-in transformers (supports headings, lists, bold, italic, code, etc.)
 */
export const notesMarkdownTransformers: Array<Transformer> = TRANSFORMERS

let emptyEditorStateJsonCache: string | null = null

export function getEmptyNotesEditorStateJson(): string {
  if (emptyEditorStateJsonCache) {
    return emptyEditorStateJsonCache
  }

  const editor = createEditor({
    nodes: notesEditorNodes,
    onError: (error) => {
      throw error
    },
  })

  emptyEditorStateJsonCache = JSON.stringify(editor.getEditorState().toJSON())
  return emptyEditorStateJsonCache
}

export function isLexicalEditorStateJson(content: string): boolean {
  try {
    const parsed = JSON.parse(content) as { root?: { type?: string } }
    return parsed.root?.type === 'root'
  } catch {
    return false
  }
}

export function markdownToLexicalJson(markdown: string): string {
  const editor = createEditor({
    nodes: notesEditorNodes,
    onError: (error) => {
      throw error
    },
  })

  let serialized = ''
  editor.update(() => {
    $convertFromMarkdownString(markdown, notesMarkdownTransformers)
    serialized = JSON.stringify(editor.getEditorState().toJSON())
  })

  if (!serialized) {
    throw new Error('Failed to convert markdown to Lexical JSON')
  }

  return serialized
}

export function lexicalJsonToMarkdown(lexicalJson: string): string {
  try {
    const editor = createEditor({
      nodes: notesEditorNodes,
      onError: (error) => {
        throw error
      },
    })

    const editorState = editor.parseEditorState(lexicalJson)

    return editorState.read(() => {
      return $convertToMarkdownString(notesMarkdownTransformers)
    })
  } catch (error) {
    throw new Error(`Lexical to Markdown conversion failed: ${error instanceof Error ? error.message : String(error)}`)
  }
}

export function normalizeNoteContent(content?: string): string {
  const raw = (content ?? '').trim()
  if (!raw) {
    return getEmptyNotesEditorStateJson()
  }

  if (isLexicalEditorStateJson(raw)) {
    return raw
  }

  return markdownToLexicalJson(raw)
}
