import type { Command } from 'prosemirror-state'
import { setBlockType, toggleMark, wrapIn } from 'prosemirror-commands'
import { undo as pmUndo, redo as pmRedo } from 'prosemirror-history'
import { wrapInList } from 'prosemirror-schema-list'
import type { EditorView } from 'prosemirror-view'
import { notesSchema } from '@/shared/editor/config'

export type HeadingTagType = 'h1' | 'h2' | 'h3'

export const formatBold: Command = toggleMark(notesSchema.marks.strong)
export const formatItalic: Command = toggleMark(notesSchema.marks.em)
export const formatInlineCode: Command = toggleMark(notesSchema.marks.code)
export const formatStrikethrough: Command = notesSchema.marks.strike
  ? toggleMark(notesSchema.marks.strike)
  : () => false
export const formatBulletList: Command = wrapInList(notesSchema.nodes.bullet_list)
export const formatOrderedList: Command = wrapInList(notesSchema.nodes.ordered_list)
export const formatQuote: Command = wrapIn(notesSchema.nodes.blockquote)
export const formatCodeBlock: Command = setBlockType(notesSchema.nodes.code_block, { language: null })
export const undo: Command = pmUndo
export const redo: Command = pmRedo

const headingCommands: Record<HeadingTagType, Command> = {
  h1: setBlockType(notesSchema.nodes.heading, { level: 1 }),
  h2: setBlockType(notesSchema.nodes.heading, { level: 2 }),
  h3: setBlockType(notesSchema.nodes.heading, { level: 3 }),
}

export function formatHeading(level: HeadingTagType): Command {
  return headingCommands[level]
}

export function setCodeBlockLanguage(view: EditorView, language: string): boolean {
  const { state, dispatch } = view
  const { $from } = state.selection
  for (let depth = $from.depth; depth >= 0; depth -= 1) {
    const node = $from.node(depth)
    if (node.type === notesSchema.nodes.code_block) {
      const pos = depth > 0 ? $from.before(depth) : 0
      const normalized = language.trim() || null
      const tr = state.tr.setNodeMarkup(pos, undefined, {
        ...node.attrs,
        language: normalized,
      })
      dispatch(tr)
      return true
    }
  }
  return false
}

/**
 * Execute a ProseMirror command on a view and focus afterwards.
 * Use this from toolbar button handlers.
 */
export function execCommand(view: EditorView | null, cmd: Command): void {
  if (!view) return
  cmd(view.state, view.dispatch, view)
  view.focus()
}
