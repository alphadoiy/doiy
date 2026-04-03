import {
  $getSelection,
  $isRangeSelection,
  FORMAT_TEXT_COMMAND,
  REDO_COMMAND,
  UNDO_COMMAND,
  type LexicalEditor,
} from 'lexical'
import { $setBlocksType } from '@lexical/selection'
import { $createHeadingNode, $createQuoteNode, type HeadingTagType } from '@lexical/rich-text'
import { $createCodeNode } from '@lexical/code'
import { INSERT_ORDERED_LIST_COMMAND, INSERT_UNORDERED_LIST_COMMAND } from '@lexical/list'
import type { NotesEditorCommands, NotesEditorToolbarState } from './context'

export function getToolbarState(editor: LexicalEditor): NotesEditorToolbarState {
  return editor.getEditorState().read(() => {
    const selection = $getSelection()
    if (!$isRangeSelection(selection)) {
      return {
        isBold: false,
        isItalic: false,
        isStrikethrough: false,
        isCode: false,
      }
    }

    return {
      isBold: selection.hasFormat('bold'),
      isItalic: selection.hasFormat('italic'),
      isStrikethrough: selection.hasFormat('strikethrough'),
      isCode: selection.hasFormat('code'),
    }
  })
}

export function createNotesEditorCommands(editor: LexicalEditor): NotesEditorCommands {
  const formatHeading = (level: HeadingTagType) => {
    editor.update(() => {
      const selection = $getSelection()
      if ($isRangeSelection(selection)) {
        $setBlocksType(selection, () => $createHeadingNode(level))
      }
    })
  }

  return {
    formatBold: () => editor.dispatchCommand(FORMAT_TEXT_COMMAND, 'bold'),
    formatItalic: () => editor.dispatchCommand(FORMAT_TEXT_COMMAND, 'italic'),
    formatStrikethrough: () => editor.dispatchCommand(FORMAT_TEXT_COMMAND, 'strikethrough'),
    formatInlineCode: () => editor.dispatchCommand(FORMAT_TEXT_COMMAND, 'code'),
    formatHeading,
    formatBulletList: () => editor.dispatchCommand(INSERT_UNORDERED_LIST_COMMAND, undefined),
    formatOrderedList: () => editor.dispatchCommand(INSERT_ORDERED_LIST_COMMAND, undefined),
    formatQuote: () => {
      editor.update(() => {
        const selection = $getSelection()
        if ($isRangeSelection(selection)) {
          $setBlocksType(selection, () => $createQuoteNode())
        }
      })
    },
    formatCodeBlock: () => {
      editor.update(() => {
        const selection = $getSelection()
        if ($isRangeSelection(selection)) {
          $setBlocksType(selection, () => $createCodeNode())
        }
      })
    },
    undo: () => editor.dispatchCommand(UNDO_COMMAND, undefined),
    redo: () => editor.dispatchCommand(REDO_COMMAND, undefined),
  }
}
