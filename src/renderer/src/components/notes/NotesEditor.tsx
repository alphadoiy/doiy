import { Circle, Check, AlertCircle, LoaderCircle } from 'lucide-react'
import { useSelector } from '@xstate/react'
import {
  getNotesWorkflowStatus,
  selectCurrentNote,
  selectNotesError,
  selectNotesIsLoading,
  type NotesWorkflowActorRef,
  type NotesWorkflowSnapshot,
  useNotesStore,
} from '../../store'
import NotesToolbar from './NotesToolbar'
import { NotesEditorShell } from './editor/NotesEditorShell'

interface SaveStatusIndicatorProps {
  status: 'idle' | 'loading' | 'dirty' | 'saving' | 'saved' | 'error'
  errorMessage: string | null
}

interface NotesEditorHeaderProps {
  title: string
  saveStatus: 'idle' | 'loading' | 'dirty' | 'saving' | 'saved' | 'error'
  errorMessage: string | null
  onTitleChange: (title: string) => void
}

function SaveStatusIndicator({ status, errorMessage }: SaveStatusIndicatorProps) {
  if (status === 'idle') return null

  return (
    <div className="flex items-center gap-2 px-4 py-2 text-xs text-[var(--on-surface-variant)]">
      {status === 'loading' && (
        <>
          <LoaderCircle size={12} className="animate-spin" />
          <span>加载中...</span>
        </>
      )}
      {status === 'dirty' && (
        <>
          <Circle size={12} />
          <span>未保存</span>
        </>
      )}
      {status === 'saving' && (
        <>
          <Circle size={12} className="animate-pulse" />
          <span>保存中...</span>
        </>
      )}
      {status === 'saved' && (
        <>
          <Check size={12} className="text-green-500" />
          <span>已保存</span>
        </>
      )}
      {status === 'error' && (
        <>
          <AlertCircle size={12} className="text-red-500" />
          <span>{errorMessage || '保存失败'}</span>
        </>
      )}
    </div>
  )
}

function NotesEditorHeader({ title, saveStatus, errorMessage, onTitleChange }: NotesEditorHeaderProps) {
  return (
    <div className="border-b border-[var(--kb-border)] bg-[var(--surface)]">
      <input
        type="text"
        value={title}
        onChange={(e) => onTitleChange(e.target.value)}
        placeholder="无标题"
        className="w-full px-6 py-4 text-2xl font-semibold bg-transparent border-none outline-none text-[var(--on-surface)] placeholder-[var(--on-surface-variant)] placeholder-opacity-40"
      />
      <div className="flex items-center justify-between px-4 pb-2">
        <NotesToolbar />
        <SaveStatusIndicator status={saveStatus} errorMessage={errorMessage} />
      </div>
    </div>
  )
}

interface NotesEditorProps {
  workflowRef: NotesWorkflowActorRef
}

export default function NotesEditor({ workflowRef }: NotesEditorProps) {
  const currentNote = useNotesStore(selectCurrentNote)
  const isLoading = useNotesStore(selectNotesIsLoading)
  const storeError = useNotesStore(selectNotesError)
  const updateDraft = useNotesStore((s) => s.updateDraft)
  const saveStatus = useSelector(workflowRef, (state: NotesWorkflowSnapshot) =>
    getNotesWorkflowStatus(String(state.value)),
  )
  const workflowErrorMessage = useSelector(
    workflowRef,
    (state: NotesWorkflowSnapshot) => state.context.errorMessage,
  )

  const effectiveSaveStatus = isLoading ? 'loading' : saveStatus
  const errorMessage = workflowErrorMessage ?? storeError

  if (!currentNote) return null

  return (
    <div className="flex-1 flex flex-col">
      <NotesEditorShell
        noteId={currentNote.id}
        initialMarkdown={currentNote.content}
        onMarkdownChange={(markdown) => {
          updateDraft({ content: markdown })
          workflowRef.send({ type: 'EDIT_CONTENT' })
        }}
        toolbar={
          <NotesEditorHeader
            title={currentNote.title}
            saveStatus={effectiveSaveStatus}
            errorMessage={errorMessage}
            onTitleChange={(title) => {
              updateDraft({ title })
              workflowRef.send({ type: 'EDIT_TITLE' })
            }}
          />
        }
      />
    </div>
  )
}
