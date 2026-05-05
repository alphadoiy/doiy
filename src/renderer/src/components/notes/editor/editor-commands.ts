import type { Command } from 'prosemirror-state'
import { setBlockType, toggleMark, wrapIn } from 'prosemirror-commands'
import { undo as pmUndo, redo as pmRedo } from 'prosemirror-history'
import { liftListItem, wrapInList } from 'prosemirror-schema-list'
import type { EditorView } from 'prosemirror-view'
import { notesSchema } from '@/shared/editor/config'

export type HeadingTagType = 'h1' | 'h2' | 'h3'

export const formatBold: Command = toggleMark(notesSchema.marks.strong)
export const formatItalic: Command = toggleMark(notesSchema.marks.em)
export const formatInlineCode: Command = toggleMark(notesSchema.marks.code)
export const formatStrikethrough: Command = notesSchema.marks.strike
  ? toggleMark(notesSchema.marks.strike)
  : () => false
export const undo: Command = pmUndo
export const redo: Command = pmRedo

function isInList(view: EditorView): boolean {
  const { $from } = view.state.selection
  for (let depth = $from.depth; depth >= 0; depth -= 1) {
    const type = $from.node(depth).type
    if (type === notesSchema.nodes.bullet_list || type === notesSchema.nodes.ordered_list) return true
  }
  return false
}

function forceApplyBlockCommand(view: EditorView | null, command: Command): void {
  if (!view) return

  let safety = 0
  while (isInList(view) && safety < 12) {
    const lifted = liftListItem(notesSchema.nodes.list_item)(view.state, view.dispatch)
    if (!lifted) break
    safety += 1
  }

  command(view.state, view.dispatch, view)
  view.focus()
}

function setNearestListNodeType(view: EditorView, targetType: typeof notesSchema.nodes.bullet_list | typeof notesSchema.nodes.ordered_list): boolean {
  const { $from } = view.state.selection
  for (let depth = $from.depth; depth >= 0; depth -= 1) {
    const node = $from.node(depth)
    if (node.type === notesSchema.nodes.bullet_list || node.type === notesSchema.nodes.ordered_list) {
      const pos = depth > 0 ? $from.before(depth) : 0
      if (node.type === targetType) return true
      view.dispatch(view.state.tr.setNodeMarkup(pos, targetType, node.attrs))
      return true
    }
  }
  return false
}

function forceListType(view: EditorView | null, targetType: typeof notesSchema.nodes.bullet_list | typeof notesSchema.nodes.ordered_list): void {
  if (!view) return
  if (setNearestListNodeType(view, targetType)) {
    view.focus()
    return
  }
  wrapInList(targetType)(view.state, view.dispatch)
  view.focus()
}

const headingCommands: Record<HeadingTagType, Command> = {
  h1: setBlockType(notesSchema.nodes.heading, { level: 1 }),
  h2: setBlockType(notesSchema.nodes.heading, { level: 2 }),
  h3: setBlockType(notesSchema.nodes.heading, { level: 3 }),
}

export function formatHeading(view: EditorView | null, level: HeadingTagType): void {
  forceApplyBlockCommand(view, headingCommands[level])
}

export function formatQuote(view: EditorView | null): void {
  forceApplyBlockCommand(view, wrapIn(notesSchema.nodes.blockquote))
}

export function formatCodeBlock(view: EditorView | null): void {
  forceApplyBlockCommand(view, setBlockType(notesSchema.nodes.code_block, { language: null }))
}

export function formatBulletList(view: EditorView | null): void {
  forceListType(view, notesSchema.nodes.bullet_list)
}

export function formatOrderedList(view: EditorView | null): void {
  forceListType(view, notesSchema.nodes.ordered_list)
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

export function toggleTaskList(view: EditorView | null): void {
  if (!view) return
  const { state } = view
  const tr = state.tr
  let changed = false

  state.doc.nodesBetween(state.selection.from, state.selection.to, (node, pos) => {
    if (node.type !== notesSchema.nodes.list_item) return
    const nextTask = !node.attrs.task
    tr.setNodeMarkup(pos, undefined, {
      ...node.attrs,
      task: nextTask,
      checked: nextTask ? Boolean(node.attrs.checked) : false,
    })
    changed = true
  })

  if (!changed) {
    formatBulletList(view)
    return
  }
  view.dispatch(tr)
  view.focus()
}

export function insertHorizontalRule(view: EditorView | null): void {
  if (!view) return
  const hr = notesSchema.nodes.horizontal_rule.create()
  const paragraph = notesSchema.nodes.paragraph.create()
  let tr = view.state.tr.replaceSelectionWith(hr)
  tr = tr.insert(tr.selection.to, paragraph)
  view.dispatch(tr.scrollIntoView())
  view.focus()
}

export function setLink(view: EditorView | null): void {
  if (!view) return
  const { state } = view
  const { from, to, empty } = state.selection
  if (empty) return
  const rawHref = window.prompt('输入链接 URL（例如 https://example.com）')
  if (!rawHref) return
  const href = rawHref.trim()
  if (!href) return
  const mark = notesSchema.marks.link.create({ href, title: null })
  view.dispatch(state.tr.addMark(from, to, mark).scrollIntoView())
  view.focus()
}

export function insertImage(view: EditorView | null): void {
  if (!view) return
  const rawSrc = window.prompt('输入图片 URL')
  if (!rawSrc) return
  const src = rawSrc.trim()
  if (!src) return
  const alt = (window.prompt('输入图片说明（可选）') ?? '').trim()
  const image = notesSchema.nodes.image.create({ src, alt: alt || null, title: null })
  view.dispatch(view.state.tr.replaceSelectionWith(image).scrollIntoView())
  view.focus()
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
