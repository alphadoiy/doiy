import { useEffect, useMemo } from 'react'
import { useMachine } from '@xstate/react'
import {
  createNotesWorkflowMachine,
  hasCurrentNoteInStore,
  hasUnsavedChangesInStore,
  loadNoteIntoStore,
  persistCurrentDraftInStore,
  useNotesStore,
} from '../../store'
import NotesSidebar from './NotesSidebar'
import NotesEditor from './NotesEditor'

const workflowInput = {
  hasCurrentNote: hasCurrentNoteInStore,
  hasUnsavedChanges: hasUnsavedChangesInStore,
  loadNote: loadNoteIntoStore,
  saveCurrentDraft: persistCurrentDraftInStore,
}

export default function NotesPage() {
  const loadNotes = useNotesStore((s) => s.loadNotes)
  const currentNote = useNotesStore((s) => s.currentNote)
  const machine = useMemo(() => createNotesWorkflowMachine(workflowInput), [])

  const [, send, workflowRef] = useMachine(machine)

  useEffect(() => {
    send({ type: 'BOOT' })
    void loadNotes().then(() => {
      send({ type: 'NOTES_LOADED' })
    })
  }, [loadNotes, send])

  return (
    <div className="flex h-full bg-[var(--surface)]">
      <NotesSidebar onSelectNote={(noteId) => send({ type: 'SWITCH_NOTE_REQUEST', noteId })} />

      <div className="flex-1 flex flex-col min-w-0 min-h-0">
        {currentNote ? (
          <NotesEditor workflowRef={workflowRef} />
        ) : (
          <div className="flex-1 flex items-center justify-center text-[var(--on-surface-variant)]">
            <div className="text-center">
              <p className="text-sm">选择一个笔记开始编辑</p>
              <p className="text-xs mt-2 opacity-60">或点击“新建笔记”创建一个新笔记</p>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
