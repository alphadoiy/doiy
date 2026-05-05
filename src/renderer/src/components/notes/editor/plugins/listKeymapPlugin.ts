import { TextSelection, type EditorState, type Transaction } from 'prosemirror-state'
import type { EditorView } from 'prosemirror-view'
import { keymap } from 'prosemirror-keymap'
import { splitListItem, liftListItem, sinkListItem } from 'prosemirror-schema-list'
import { notesSchema } from '@/shared/editor/config'

function getAncestorDepthByType(state: EditorState, typeName: string): number | null {
  const { $from } = state.selection
  for (let depth = $from.depth; depth >= 0; depth -= 1) {
    if ($from.node(depth).type.name === typeName) return depth
  }
  return null
}

function handleListEnter(state: EditorState, dispatch?: (tr: Transaction) => void, view?: EditorView): boolean {
  if (!state.selection.empty) return false

  const listItemDepth = getAncestorDepthByType(state, 'list_item')
  if (listItemDepth == null) return false
  const listItemNode = state.selection.$from.node(listItemDepth)
  const isTask = Boolean(listItemNode.attrs.task)
  const isEmpty = listItemNode.textContent.trim().length === 0

  if (isEmpty) {
    return liftListItem(notesSchema.nodes.list_item)(state, dispatch)
  }

  const didSplit = splitListItem(notesSchema.nodes.list_item)(state, dispatch)
  if (!didSplit || !isTask || !view) return didSplit

  const nextState = view.state
  const nextDepth = getAncestorDepthByType(nextState, 'list_item')
  if (nextDepth == null) return didSplit

  const pos = nextState.selection.$from.before(nextDepth)
  const node = nextState.doc.nodeAt(pos)
  if (!node || node.type !== notesSchema.nodes.list_item) return didSplit

  view.dispatch(nextState.tr.setNodeMarkup(pos, undefined, {
    ...node.attrs,
    task: true,
    checked: false,
  }))
  return true
}

function handleListBackspace(state: EditorState, dispatch?: (tr: Transaction) => void): boolean {
  if (!state.selection.empty) return false

  const { $from } = state.selection
  const listItemDepth = getAncestorDepthByType(state, 'list_item')
  if (listItemDepth == null) return false
  if ($from.parentOffset !== 0) return false

  // Notion-like: at the start of a list item, backspace removes/lifts list formatting.
  return liftListItem(notesSchema.nodes.list_item)(state, dispatch)
}

function handleBackspaceAtEmptyParagraphAfterList(state: EditorState, dispatch?: (tr: Transaction) => void): boolean {
  if (!state.selection.empty) return false
  const { $from } = state.selection
  if ($from.parent.type !== notesSchema.nodes.paragraph) return false
  if ($from.parentOffset !== 0) return false
  if ($from.parent.textContent.trim().length > 0) return false
  if ($from.depth < 1) return false

  const paragraphDepth = $from.depth
  const paragraphPos = $from.before(paragraphDepth)
  const paragraphNode = $from.node(paragraphDepth)
  const container = $from.node($from.depth - 1)
  const index = $from.index($from.depth - 1)
  if (index <= 0) return false

  const prev = container.child(index - 1)
  const isList = prev.type === notesSchema.nodes.bullet_list || prev.type === notesSchema.nodes.ordered_list
  if (!isList) return false
  if (!dispatch) return true

  const deleteFrom = paragraphPos
  const deleteTo = paragraphPos + paragraphNode.nodeSize
  let tr = state.tr.delete(deleteFrom, deleteTo)
  const targetPos = Math.max(0, deleteFrom - 1)
  tr = tr.setSelection(TextSelection.near(tr.doc.resolve(targetPos), -1))
  dispatch(tr.scrollIntoView())
  return true
}

function handleDeleteAtEmptyParagraphBeforeList(state: EditorState, dispatch?: (tr: Transaction) => void): boolean {
  if (!state.selection.empty) return false
  const { $from } = state.selection
  if ($from.parent.type !== notesSchema.nodes.paragraph) return false
  if ($from.parentOffset !== $from.parent.content.size) return false
  if ($from.parent.textContent.trim().length > 0) return false
  if ($from.depth < 1) return false

  const paragraphDepth = $from.depth
  const paragraphPos = $from.before(paragraphDepth)
  const paragraphNode = $from.node(paragraphDepth)
  const container = $from.node($from.depth - 1)
  const index = $from.index($from.depth - 1)
  if (index >= container.childCount - 1) return false

  const next = container.child(index + 1)
  const isList = next.type === notesSchema.nodes.bullet_list || next.type === notesSchema.nodes.ordered_list
  if (!isList) return false
  if (!dispatch) return true

  let tr = state.tr.delete(paragraphPos, paragraphPos + paragraphNode.nodeSize)
  const targetPos = Math.min(tr.doc.content.size, paragraphPos + 1)
  tr = tr.setSelection(TextSelection.near(tr.doc.resolve(targetPos), 1))
  dispatch(tr.scrollIntoView())
  return true
}

export function createListKeymapPlugin() {
  return keymap({
    Enter: (state, dispatch, view) => handleListEnter(state, dispatch, view ?? undefined),
    Backspace: (state, dispatch) => {
      if (handleListBackspace(state, dispatch)) return true
      if (handleBackspaceAtEmptyParagraphAfterList(state, dispatch)) return true
      return false
    },
    Delete: (state, dispatch) => {
      if (handleDeleteAtEmptyParagraphBeforeList(state, dispatch)) return true
      return false
    },
    Tab: (state, dispatch) => sinkListItem(notesSchema.nodes.list_item)(state, dispatch),
    'Shift-Tab': (state, dispatch) => liftListItem(notesSchema.nodes.list_item)(state, dispatch),
  })
}
