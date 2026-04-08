/**
 * Shared Lexical editor configuration for both main and renderer processes.
 *
 * Used by:
 * - Renderer: NotesEditorShell for interactive editing
 * - Main: ThumbnailService for Lexical → Markdown conversion
 */

import { HeadingNode, QuoteNode } from '@lexical/rich-text'
import { ListNode, ListItemNode } from '@lexical/list'
import { CodeNode, CodeHighlightNode } from '@lexical/code'
import { LinkNode } from '@lexical/link'
import { TRANSFORMERS } from '@lexical/markdown'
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
]

/**
 * Markdown transformers for bidirectional conversion.
 * Uses Lexical's built-in transformers (supports headings, lists, bold, italic, code, etc.)
 */
export const notesMarkdownTransformers: Array<Transformer> = TRANSFORMERS
