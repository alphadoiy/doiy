import { $getSelection, $isRangeSelection, $getNodeByKey, type LexicalEditor } from 'lexical'
import { $isCodeNode, type CodeNode } from '@lexical/code'
import { normalizeCodeLanguage } from '@/shared/editor/code-languages'

export function $getCodeNodeFromSelection(): CodeNode | null {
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
}

export function setCodeBlockLanguageByKey(editor: LexicalEditor, codeBlockKey: string, language: string): void {
  editor.update(() => {
    const node = $getNodeByKey(codeBlockKey)
    if (!$isCodeNode(node)) {
      return
    }

    const normalizedLanguage = normalizeCodeLanguage(language)
    node.setLanguage(normalizedLanguage || null)
  })
}

export function clearCodeBlockLanguageByKey(editor: LexicalEditor, codeBlockKey: string): void {
  setCodeBlockLanguageByKey(editor, codeBlockKey, '')
}
