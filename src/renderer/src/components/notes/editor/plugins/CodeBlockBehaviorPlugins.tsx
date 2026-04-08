import { useEffect } from 'react'
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext'
import { $createCodeNode, $isCodeNode, CodeNode } from '@lexical/code'
import { $getSelection, $isParagraphNode, $isRangeSelection, COMMAND_PRIORITY_HIGH, KEY_SPACE_COMMAND } from 'lexical'

export function CodeBlockMarkdownShortcutPlugin() {
  const [editor] = useLexicalComposerContext()

  useEffect(() => {
    return editor.registerCommand(
      KEY_SPACE_COMMAND,
      (event) => {
        let handled = false

        editor.update(() => {
          const selection = $getSelection()
          if (!$isRangeSelection(selection) || !selection.isCollapsed()) {
            return
          }

          const anchorNode = selection.anchor.getNode()
          const paragraph = $isParagraphNode(anchorNode) ? anchorNode : anchorNode.getParent()
          if (!$isParagraphNode(paragraph)) {
            return
          }

          const text = paragraph.getTextContent()
          if (text !== '```' && text !== '``` ') {
            return
          }

          const codeNode = $createCodeNode(null)
          paragraph.replace(codeNode)
          codeNode.selectStart()
          handled = true
        })

        if (handled) {
          event?.preventDefault()
        }

        return handled
      },
      COMMAND_PRIORITY_HIGH,
    )
  }, [editor])

  return null
}

export function CodeBlockNormalizationPlugin() {
  const [editor] = useLexicalComposerContext()

  useEffect(() => {
    return editor.registerNodeTransform(CodeNode, (codeNode) => {
      const parent = codeNode.getParent()
      if ($isCodeNode(parent)) {
        const children = codeNode.getChildren()
        for (const child of children) {
          codeNode.insertBefore(child)
        }
        codeNode.remove()
      }
    })
  }, [editor])

  return null
}
