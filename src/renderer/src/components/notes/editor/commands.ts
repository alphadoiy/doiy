import {
  $getSelection,
  $isRangeSelection,
  FORMAT_TEXT_COMMAND,
  REDO_COMMAND,
  UNDO_COMMAND,
  type LexicalEditor,
  $getNodeByKey,
} from 'lexical'
import { $setBlocksType } from '@lexical/selection'
import { $createHeadingNode, $createQuoteNode, type HeadingTagType } from '@lexical/rich-text'
import { $createCodeNode, $isCodeNode } from '@lexical/code'
import { INSERT_ORDERED_LIST_COMMAND, INSERT_UNORDERED_LIST_COMMAND } from '@lexical/list'
import { normalizeCodeLanguage } from '@/shared/editor/code-languages'
import type { NotesEditorCommands, NotesEditorToolbarState } from './context'

function getActiveCodeNodeFromSelection(editor: LexicalEditor) {
  return editor.getEditorState().read(() => {
    const selection = $getSelection()
    if (!$isRangeSelection(selection)) {
      return null
    }

    const anchorNode = selection.anchor.getNode()
    const anchorCodeNode = $isCodeNode(anchorNode) ? anchorNode : anchorNode.getParent()
    const focusNode = selection.focus.getNode()
    const focusCodeNode = $isCodeNode(focusNode) ? focusNode : focusNode.getParent()

    if ($isCodeNode(anchorCodeNode)) {
      return anchorCodeNode
    }

    return $isCodeNode(focusCodeNode) ? focusCodeNode : null
  })
}

export function getToolbarState(editor: LexicalEditor): NotesEditorToolbarState {
  return editor.getEditorState().read(() => {
    const selection = $getSelection()
    if (!$isRangeSelection(selection)) {
      return {
        isBold: false,
        isItalic: false,
        isStrikethrough: false,
        isCode: false,
        isInCodeBlock: false,
        currentCodeLanguage: '',
        activeCodeBlockKey: null,
      }
    }

    const anchorNode = selection.anchor.getNode()
    const anchorCodeNode = $isCodeNode(anchorNode) ? anchorNode : anchorNode.getParent()
    const focusNode = selection.focus.getNode()
    const focusCodeNode = $isCodeNode(focusNode) ? focusNode : focusNode.getParent()
    const codeNode = $isCodeNode(anchorCodeNode)
      ? anchorCodeNode
      : $isCodeNode(focusCodeNode)
        ? focusCodeNode
        : null

    return {
      isBold: selection.hasFormat('bold'),
      isItalic: selection.hasFormat('italic'),
      isStrikethrough: selection.hasFormat('strikethrough'),
      isCode: selection.hasFormat('code'),
      isInCodeBlock: !!codeNode,
      currentCodeLanguage: normalizeCodeLanguage(codeNode?.getLanguage() ?? ''),
      activeCodeBlockKey: codeNode?.getKey() ?? null,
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

  const setCodeBlockLanguageByKey = (codeBlockKey: string, language: string) => {
    editor.update(() => {
      const node = $getNodeByKey(codeBlockKey)
      if (!$isCodeNode(node)) {
        return
      }

      const normalizedLanguage = normalizeCodeLanguage(language)
      node.setLanguage(normalizedLanguage || null)
    })
  }

  const setCodeBlockLanguage = (language: string) => {
    const activeCodeNode = getActiveCodeNodeFromSelection(editor)
    if (!activeCodeNode) {
      return
    }
    setCodeBlockLanguageByKey(activeCodeNode.getKey(), language)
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
          $setBlocksType(selection, () => $createCodeNode(null))
        }
      })
    },
    setCodeBlockLanguage,
    setCodeBlockLanguageByKey,
    clearCodeBlockLanguage: () => {
      setCodeBlockLanguage('')
    },
    clearCodeBlockLanguageByKey: (codeBlockKey: string) => {
      setCodeBlockLanguageByKey(codeBlockKey, '')
    },
    undo: () => editor.dispatchCommand(UNDO_COMMAND, undefined),
    redo: () => editor.dispatchCommand(REDO_COMMAND, undefined),
  }
}
