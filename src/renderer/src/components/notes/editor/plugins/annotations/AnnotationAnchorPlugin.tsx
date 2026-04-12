import { useEffect } from 'react'
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext'
import { $getRoot, COMMAND_PRIORITY_EDITOR, $isElementNode, $isRangeSelection, $isTextNode, type LexicalNode, type RangeSelection } from 'lexical'
import { $getSelection } from 'lexical'
import { $isMarkNode, $unwrapMarkNode, $wrapSelectionInMarkNode } from '@lexical/mark'
import type { AnchorPayloadV1 } from '@/shared/ipc'
import { useAnnotationsStore } from '@/renderer/src/store'
import { CREATE_ANNOTATION_COMMAND, type CreateAnnotationIntent, type AnnotationPluginSharedProps } from './types'

const CONTEXT_CHARS = 24

function getNodePath(node: LexicalNode): number[] {
  const path: number[] = []
  let current: LexicalNode | null = node

  while (current !== null) {
    const nextParent: LexicalNode | null = current.getParent()
    if (nextParent === null) {
      break
    }
    path.unshift(current.getIndexWithinParent())
    current = nextParent
  }

  return path
}

function getSelectionEdges(selection: RangeSelection) {
  const anchorNode = selection.anchor.getNode()
  const focusNode = selection.focus.getNode()

  if (!$isTextNode(anchorNode) || !$isTextNode(focusNode)) {
    return null
  }

  const isBackward = selection.isBackward()
  return {
    startNode: isBackward ? focusNode : anchorNode,
    startOffset: isBackward ? selection.focus.offset : selection.anchor.offset,
    endNode: isBackward ? anchorNode : focusNode,
    endOffset: isBackward ? selection.anchor.offset : selection.focus.offset,
  }
}

function buildAnchorPayload(selection: RangeSelection, markId: string): AnchorPayloadV1 | null {
  const edges = getSelectionEdges(selection)
  if (!edges) {
    return null
  }

  const exact = selection.getTextContent().trim()
  if (!exact) {
    return null
  }

  return {
    version: 1,
    runtime: {
      markIds: [markId],
    },
    selectors: {
      textQuote: {
        exact,
        prefix: edges.startNode.getTextContent().slice(Math.max(0, edges.startOffset - CONTEXT_CHARS), edges.startOffset),
        suffix: edges.endNode.getTextContent().slice(edges.endOffset, edges.endOffset + CONTEXT_CHARS),
      },
      nodePath: {
        startPath: getNodePath(edges.startNode),
        startOffset: edges.startOffset,
        endPath: getNodePath(edges.endNode),
        endOffset: edges.endOffset,
      },
    },
    metadata: {
      createdFrom: 'selection',
      lastResolvedAt: Date.now(),
      lastResolveReason: 'editor-selection-create',
    },
  }
}

function removeAnnotationMark(editor: ReturnType<typeof useLexicalComposerContext>[0], markId: string): void {
  editor.update(() => {
    const stack: LexicalNode[] = [$getRoot()]

    while (stack.length > 0) {
      const node = stack.pop()
      if (!node) {
        continue
      }

      if ($isMarkNode(node) && node.hasID(markId)) {
        if (node.getIDs().length === 1) {
          $unwrapMarkNode(node)
        } else {
          node.deleteID(markId)
        }
        return
      }

      if ($isElementNode(node)) {
        stack.push(...node.getChildren())
      }
    }
  })
}

export function AnnotationAnchorPlugin({ noteId }: AnnotationPluginSharedProps) {
  const [editor] = useLexicalComposerContext()

  useEffect(() => {
    return editor.registerCommand(
      CREATE_ANNOTATION_COMMAND,
      (payload: CreateAnnotationIntent) => {
        let markId: string | null = null
        let anchor: AnchorPayloadV1 | null = null

        editor.update(() => {
          const selection = $getSelection()
          if (!$isRangeSelection(selection) || selection.isCollapsed()) {
            return
          }

          markId = crypto.randomUUID()
          anchor = buildAnchorPayload(selection, markId)
          if (!markId || !anchor) {
            markId = null
            anchor = null
            return
          }

          $wrapSelectionInMarkNode(selection, selection.isBackward(), markId)
        })

        const createdMarkId = markId
        const createdAnchor = anchor

        if (!createdMarkId || !createdAnchor) {
          return true
        }

        void useAnnotationsStore
          .getState()
          .createFromSelection(noteId, createdAnchor, payload.draftComment)
          .then((thread) => {
            if (!thread) {
              removeAnnotationMark(editor, createdMarkId)
            }
          })

        return true
      },
      COMMAND_PRIORITY_EDITOR,
    )
  }, [editor, noteId])

  return null
}
