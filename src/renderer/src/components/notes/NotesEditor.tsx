import { useCallback } from 'react'
import { Circle, Check } from 'lucide-react'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { useSelector } from '@xstate/react'
import HypotrochoidLoader from '../ui/HypotrochoidLoader'
import {
  getNotesWorkflowStatus,
  selectHasUnsavedChanges,
  type NotesWorkflowActorRef,
  type NotesWorkflowSnapshot,
  useNotesStore,
} from '../../store'
import NotesToolbar from './NotesToolbar'
import { NotesEditorShell } from './editor/NotesEditorShell'

type SaveStatus = 'unsaved' | 'saving' | 'saved'

interface SaveStatusIndicatorProps {
  status: SaveStatus
}

interface NotesEditorHeaderProps {
  title: string
  saveStatus: SaveStatus | null
  onTitleChange: (title: string) => void
}

function SaveStatusIndicator({ status }: SaveStatusIndicatorProps) {
  const prefersReducedMotion = useReducedMotion()
  const transition = prefersReducedMotion
    ? { duration: 0 }
    : { duration: 0.18, ease: [0.22, 1, 0.36, 1] as const }

  return (
    <div className="flex h-6 min-w-[112px] items-center justify-end">
      <AnimatePresence initial={false} mode="wait">
        <motion.div
          key={status}
          initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: 2 }}
          animate={{ opacity: 1, y: 0 }}
          exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -2 }}
          transition={transition}
          className="flex items-center gap-2 text-xs text-[var(--on-surface-variant)]"
        >
          {status === 'unsaved' && (
            <>
              <Circle size={12} className="shrink-0" />
              <span>未保存</span>
            </>
          )}
          {status === 'saving' && (
            <>
              <HypotrochoidLoader size={12} decorative className="!gap-0" />
              <span>保存中...</span>
            </>
          )}
          {status === 'saved' && (
            <>
              <Check size={12} className="shrink-0 text-green-500" />
              <span>已保存</span>
            </>
          )}
        </motion.div>
      </AnimatePresence>
    </div>
  )
}

function NotesEditorHeader({
  title,
  saveStatus,
  onTitleChange,
}: NotesEditorHeaderProps) {
  return (
    <div className="border-b border-[var(--kb-border)] bg-[color-mix(in_oklch,var(--surface-container),transparent_70%)] backdrop-blur-md supports-[backdrop-filter]:bg-[color-mix(in_oklch,var(--surface-container),transparent_78%)]">
      <input
        type="text"
        value={title}
        onChange={(e) => onTitleChange(e.target.value)}
        placeholder="无标题"
        className="w-full border-none bg-transparent px-6 py-4 text-2xl font-semibold text-[var(--on-surface)] outline-none placeholder-[var(--on-surface-variant)] placeholder-opacity-40"
      />
      <div className="flex items-center justify-between px-4 pb-2">
        <NotesToolbar />
        {saveStatus ? <SaveStatusIndicator status={saveStatus} /> : null}
      </div>
    </div>
  )
}

interface NotesEditorProps {
  workflowRef: NotesWorkflowActorRef
}

function resolveSaveStatus(
  workflowStatus: ReturnType<typeof getNotesWorkflowStatus>,
  hasUnsavedChanges: boolean,
): SaveStatus {
  if (workflowStatus === 'saving') return 'saving'
  if (hasUnsavedChanges) return 'unsaved'
  return 'saved'
}

export default function NotesEditor({ workflowRef }: NotesEditorProps) {
  const noteId = useNotesStore((s) => s.currentNoteId)
  const noteTitle = useNotesStore((s) => s.currentNote?.title ?? '')
  const isLoading = useNotesStore((s) => s.isLoading)
  const hasUnsavedChanges = useNotesStore(selectHasUnsavedChanges)
  const updateDraft = useNotesStore((s) => s.updateDraft)
  const persistedContent = useNotesStore((s) => s.persistedNote?.content ?? '')
  const workflowStatus = useSelector(workflowRef, (state: NotesWorkflowSnapshot) =>
    getNotesWorkflowStatus(String(state.value)),
  )

  const onTitleChange = useCallback(
    (title: string) => {
      updateDraft({ title })
      workflowRef.send({ type: 'EDIT_TITLE' })
    },
    [updateDraft, workflowRef],
  )

  const onContentChange = useCallback(
    (pmJson: string) => {
      updateDraft({ content: pmJson })
      workflowRef.send({ type: 'EDIT_CONTENT' })
    },
    [updateDraft, workflowRef],
  )

  if (!noteId) return null

  const saveStatus = isLoading ? null : resolveSaveStatus(workflowStatus, hasUnsavedChanges)

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <NotesEditorShell
        noteId={noteId}
        initialContent={persistedContent}
        onContentChange={onContentChange}

        toolbar={
          <NotesEditorHeader
            title={noteTitle}
            saveStatus={saveStatus}
            onTitleChange={onTitleChange}
          />
        }
      />
    </div>
  )
}
