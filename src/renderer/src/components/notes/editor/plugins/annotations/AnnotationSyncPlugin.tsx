import { useEffect, useMemo, useRef } from 'react'
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext'
import { $getRoot, $isElementNode, type LexicalNode } from 'lexical'
import { $isMarkNode, MarkNode } from '@lexical/mark'
import { selectThreadsForCurrentNote, useAnnotationsStore } from '@/renderer/src/store'
import type { AnnotationStatus } from '@/shared/ipc'
import type { AnnotationPluginSharedProps } from './types'

type MarkBinding = {
  key: string
  ids: string[]
}

function collectMarkBindings(): MarkBinding[] {
  const bindings: MarkBinding[] = []
  const stack: LexicalNode[] = [$getRoot()]

  while (stack.length > 0) {
    const node = stack.pop()
    if (!node) {
      continue
    }

    if ($isMarkNode(node)) {
      bindings.push({
        key: node.getKey(),
        ids: node.getIDs(),
      })
    }

    if ($isElementNode(node)) {
      stack.push(...node.getChildren())
    }
  }

  return bindings
}

export function AnnotationSyncPlugin({ noteId }: AnnotationPluginSharedProps) {
  const [editor] = useLexicalComposerContext()
  const selectThreads = useMemo(() => selectThreadsForCurrentNote(noteId), [noteId])
  const threads = useAnnotationsStore(selectThreads)
  const activeAnnotationId = useAnnotationsStore((state) => state.activeAnnotationId)
  const lastScrolledAnnotationIdRef = useRef<string | null>(null)

  useEffect(() => {
    const statusById = new Map<string, AnnotationStatus>(threads.map((thread) => [thread.annotation.id, thread.annotation.status]))

    const syncDomState = () => {
      const bindings = editor.getEditorState().read(() => collectMarkBindings())

      for (const binding of bindings) {
        const element = editor.getElementByKey(binding.key)
        if (!element) {
          continue
        }

        const matchedId = binding.ids.find((id) => statusById.has(id)) ?? binding.ids[0] ?? null
        const status = matchedId ? statusById.get(matchedId) ?? null : null
        const isActive = activeAnnotationId !== null && binding.ids.includes(activeAnnotationId)

        if (status) {
          element.dataset.annotationStatus = status
        } else {
          delete element.dataset.annotationStatus
        }

        element.dataset.annotationState = isActive ? 'active' : 'idle'
        element.dataset.annotationIds = binding.ids.join(',')
      }
    }

    syncDomState()
    return editor.registerMutationListener(MarkNode, () => {
      syncDomState()
    })
  }, [activeAnnotationId, editor, threads])

  useEffect(() => {
    if (!activeAnnotationId) {
      lastScrolledAnnotationIdRef.current = null
      return
    }

    if (lastScrolledAnnotationIdRef.current === activeAnnotationId) {
      return
    }

    const bindings = editor.getEditorState().read(() => collectMarkBindings())
    const targetBinding = bindings.find((binding) => binding.ids.includes(activeAnnotationId))
    const element = targetBinding ? editor.getElementByKey(targetBinding.key) : null

    if (!element) {
      return
    }

    lastScrolledAnnotationIdRef.current = activeAnnotationId
    element.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' })
  }, [activeAnnotationId, editor])

  return null
}
