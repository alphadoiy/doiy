import { useEffect, useMemo } from 'react'
import { useMachine } from '@xstate/react'
import {
  createNotesWorkflowMachine,
  hasCurrentNoteInStore,
  hasUnsavedChangesInStore,
  loadNoteIntoStore,
  persistCurrentDraftInStore,
  useAnnotationsStore,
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
  const loadThreads = useAnnotationsStore((s) => s.loadThreads)
  const subscribeAnnotationEvents = useAnnotationsStore((s) => s.subscribeAnnotationEvents)
  const machine = useMemo(() => createNotesWorkflowMachine(workflowInput), [])

  const [, send, workflowRef] = useMachine(machine)

  useEffect(() => {
    send({ type: 'BOOT' })
    void loadNotes().then(() => {
      send({ type: 'NOTES_LOADED' })
    })
  }, [loadNotes, send])

  // Flush unsaved draft before the window closes.
  // The IPC message is sent synchronously by Electron; the main process
  // handles the DB write before `will-quit` fires and closes the database.
  useEffect(() => {
    const flush = () => {
      if (hasUnsavedChangesInStore()) {
        void persistCurrentDraftInStore()
      }
    }
    window.addEventListener('beforeunload', flush)
    return () => window.removeEventListener('beforeunload', flush)
  }, [])

  useEffect(() => {
    const dispose = subscribeAnnotationEvents()
    return () => {
      dispose()
    }
  }, [subscribeAnnotationEvents])

  useEffect(() => {
    if (!currentNote?.id) {
      return
    }

    void loadThreads(currentNote.id)
  }, [currentNote?.id, loadThreads])

  return (
    <div className="flex h-full bg-[var(--surface)]">
      <NotesSidebar onSelectNote={(noteId) => send({ type: 'SWITCH_NOTE_REQUEST', noteId })} />

      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        {currentNote ? (
          <div className="flex min-h-0 min-w-0 flex-1">
            <NotesEditor workflowRef={workflowRef} />
          </div>
        ) : (
          <div className="flex flex-1 items-center justify-center text-[var(--on-surface-variant)]">
            <div className="text-center">
              <p className="text-sm">选择一个笔记开始编辑</p>
              <p className="mt-2 text-xs opacity-60">或点击“新建笔记”创建一个新笔记</p>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
