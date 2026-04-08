import { useCallback } from 'react'
import type { NotesWorkflowActorRef } from '../../../store'

interface UseNotesEditorBridgeOptions {
  workflowRef: NotesWorkflowActorRef
  updateDraft: (updates: { title?: string; content?: string }) => void
}

interface NotesEditorBridge {
  onTitleChange: (title: string) => void
  onContentChange: (lexicalJson: string) => void
}

export function useNotesEditorBridge({ workflowRef, updateDraft }: UseNotesEditorBridgeOptions): NotesEditorBridge {
  const onTitleChange = useCallback(
    (title: string) => {
      updateDraft({ title })
      workflowRef.send({ type: 'EDIT_TITLE' })
    },
    [updateDraft, workflowRef],
  )

  const onContentChange = useCallback(
    (lexicalJson: string) => {
      updateDraft({ content: lexicalJson })
      workflowRef.send({ type: 'EDIT_CONTENT' })
    },
    [updateDraft, workflowRef],
  )

  return { onTitleChange, onContentChange }
}
