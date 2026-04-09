import { useEffect } from 'react'
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext'
import { $createCodeNode, $isCodeNode, CodeNode } from '@lexical/code'
import { $getSelection, $isParagraphNode, $isRangeSelection, $isLineBreakNode, COMMAND_PRIORITY_HIGH, KEY_SPACE_COMMAND } from 'lexical'

function shouldConvertParagraphToCodeBlock(editor: ReturnType<typeof useLexicalComposerContext>[0]): boolean {
  return editor.getEditorState().read(() => {
    const selection = $getSelection()
    if (!$isRangeSelection(selection) || !selection.isCollapsed()) {
      return false
    }

    const anchorNode = selection.anchor.getNode()
    const paragraph = $isParagraphNode(anchorNode) ? anchorNode : anchorNode.getParent()
    if (!$isParagraphNode(paragraph)) {
      return false
    }

    return paragraph.getTextContent().trimEnd() === '```'
  })
}

export function CodeBlockMarkdownShortcutPlugin() {
  const [editor] = useLexicalComposerContext()

  useEffect(() => {
    return editor.registerCommand(
      KEY_SPACE_COMMAND,
      (event) => {
        if (!shouldConvertParagraphToCodeBlock(editor)) {
          return false
        }

        event?.preventDefault()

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

          const codeNode = $createCodeNode(null)
          paragraph.replace(codeNode)
          codeNode.selectStart()
        })

        return true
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
      // Case 1: unwrap nested code nodes (e.g. from copy-paste of Lexical content)
      const parent = codeNode.getParent()
      if ($isCodeNode(parent)) {
        const children = codeNode.getChildren()
        for (const child of children) {
          codeNode.insertBefore(child)
        }
        codeNode.remove()
        return
      }

      // Case 2: strip trailing LineBreakNode — HTML <pre><code> blocks from
      // Notion/ima-style editors include a trailing \n before </code></pre>,
      // which Lexical converts into an extra blank line at the end of the block.
      const lastChild = codeNode.getLastChild()
      if ($isLineBreakNode(lastChild)) {
        // Only remove if the second-to-last child is NOT also a linebreak
        // (i.e. the user hasn't intentionally left an empty line at the end)
        const prev = lastChild.getPreviousSibling()
        if (prev !== null && !$isLineBreakNode(prev)) {
          lastChild.remove()
        }
      }
    })
  }, [editor])

  return null
}
