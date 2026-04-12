import { useEffect } from 'react'
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext'
import { $getSelection, $isRangeSelection, $isTextNode } from 'lexical'
import { $getMarkIDs } from '@lexical/mark'
import { useAnnotationsStore } from '@/renderer/src/store'
import type { AnnotationPluginSharedProps } from './types'

function resolveAnnotationIdFromTarget(target: EventTarget | null): string | null {
  if (!(target instanceof HTMLElement)) {
    return null
  }

  const markElement = target.closest<HTMLElement>('.notes-annotation-mark')
  if (!markElement?.dataset.annotationIds) {
    return null
  }

  return markElement.dataset.annotationIds.split(',').find(Boolean) ?? null
}

export function AnnotationInteractionPlugin(_props: AnnotationPluginSharedProps) {
  const [editor] = useLexicalComposerContext()

  useEffect(() => {
    return editor.registerUpdateListener(() => {
      editor.getEditorState().read(() => {
        const selection = $getSelection()
        if (!$isRangeSelection(selection)) {
          useAnnotationsStore.getState().setActiveAnnotationId(null)
          return
        }

        const anchorNode = selection.anchor.getNode()
        if (!$isTextNode(anchorNode)) {
          useAnnotationsStore.getState().setActiveAnnotationId(null)
          return
        }

        const markIds = $getMarkIDs(anchorNode, selection.anchor.offset)
        useAnnotationsStore.getState().setActiveAnnotationId(markIds?.[0] ?? null)
      })
    })
  }, [editor])

  useEffect(() => {
    return editor.registerRootListener((rootElement, prevRootElement) => {
      const handlePointerDown = (event: PointerEvent) => {
        const annotationId = resolveAnnotationIdFromTarget(event.target)
        if (!annotationId) {
          return
        }

        useAnnotationsStore.getState().setActiveAnnotationId(annotationId)
      }

      prevRootElement?.removeEventListener('pointerdown', handlePointerDown)
      rootElement?.addEventListener('pointerdown', handlePointerDown)
    })
  }, [editor])

  return null
}
