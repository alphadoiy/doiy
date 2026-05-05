import { TextSelection, type EditorState, type Transaction } from 'prosemirror-state'
import { keymap } from 'prosemirror-keymap'
import { liftTarget } from 'prosemirror-transform'
import { notesSchema } from '@/shared/editor/config'

function findBlockDepthByType(state: EditorState, typeName: string): number | null {
  const { $from } = state.selection
  for (let depth = $from.depth; depth >= 0; depth -= 1) {
    if ($from.node(depth).type.name === typeName) return depth
  }
  return null
}

function exitCodeBlock(state: EditorState, dispatch?: (tr: Transaction) => void): boolean {
  const depth = findBlockDepthByType(state, 'code_block')
  if (depth == null) return false
  if (!dispatch) return true

  const after = state.selection.$from.after(depth)
  const paragraph = notesSchema.nodes.paragraph.createAndFill()
  if (!paragraph) return false
  let tr = state.tr.insert(after, paragraph)
  tr = tr.setSelection(TextSelection.near(tr.doc.resolve(after + 1)))
  dispatch(tr.scrollIntoView())
  return true
}

function newlineInCodeBlock(state: EditorState, dispatch?: (tr: Transaction) => void): boolean {
  const depth = findBlockDepthByType(state, 'code_block')
  if (depth == null) return false
  if (!dispatch) return true
  dispatch(state.tr.insertText('\n').scrollIntoView())
  return true
}

function downgradeBlockToParagraphOnBackspace(state: EditorState, dispatch?: (tr: Transaction) => void): boolean {
  if (!state.selection.empty) return false
  const { $from } = state.selection
  if ($from.parentOffset !== 0) return false

  const headingDepth = findBlockDepthByType(state, 'heading')
  if (headingDepth != null && headingDepth > 0) {
    if (!dispatch) return true
    const pos = $from.before(headingDepth)
    const tr = state.tr.setNodeMarkup(pos, notesSchema.nodes.paragraph)
    dispatch(tr.scrollIntoView())
    return true
  }

  const codeDepth = findBlockDepthByType(state, 'code_block')
  if (codeDepth != null && codeDepth > 0) {
    if (!dispatch) return true
    const pos = $from.before(codeDepth)
    const tr = state.tr.setNodeMarkup(pos, notesSchema.nodes.paragraph)
    dispatch(tr.scrollIntoView())
    return true
  }

  const quoteDepth = findBlockDepthByType(state, 'blockquote')
  if (quoteDepth == null || quoteDepth === 0) return false
  if (!dispatch) return true

  const range = $from.blockRange()
  if (!range) return false
  const target = liftTarget(range)
  if (target == null) return false
  const tr = state.tr.lift(range, target)
  dispatch(tr.scrollIntoView())
  return true
}

export function createBlockKeymapPlugin() {
  return keymap({
    Enter: (state, dispatch) => newlineInCodeBlock(state, dispatch),
    'Mod-Enter': (state, dispatch) => exitCodeBlock(state, dispatch),
    Backspace: (state, dispatch) => downgradeBlockToParagraphOnBackspace(state, dispatch),
  })
}
