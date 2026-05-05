import { create } from 'zustand'
import type { IpcResponse, Note } from '@/shared/ipc'
import { getLogger } from '../lib/logger'
import { useKnowledgeStore } from './useKnowledgeStore'
import { useKnowledgeActionsStore } from './useKnowledgeActionsStore'
export type { Note } from '@/shared/ipc'

const logger = getLogger('notes.store')

type NotesStoreError = { message: string }

interface NotesState {
  notes: Note[]
  currentNoteId: string | null
  currentNote: Note | null
  persistedNote: Note | null
  isLoading: boolean
  error: string | null
}

interface NotesActions {
  loadNotes: () => Promise<void>
  loadNoteById: (id: string) => Promise<void>
  createNote: (title: string, content?: string) => Promise<Note | null>
  createNoteFromDocument: (documentId: string, title: string) => Promise<Note | null>
  updateDraft: (updates: { title?: string; content?: string }) => void
  persistCurrentDraft: () => Promise<boolean>
  deleteNote: (id: string) => Promise<void>
  renameNote: (id: string, title: string) => Promise<boolean>
  listLinkedDocumentNames: (noteId: string) => Promise<string[]>
  clearCurrentNote: () => void
}

export interface NotesStoreSnapshot {
  currentNoteId: string | null
  currentNote: Note | null
  persistedNote: Note | null
}

function getErrorMessage(error: string | NotesStoreError | null | undefined, fallback: string): string {
  if (!error) return fallback
  return typeof error === 'string' ? error : error.message
}

export function getNotesStateSnapshot(): NotesStoreSnapshot {
  const state = useNotesStore.getState()
  return {
    currentNoteId: state.currentNoteId,
    currentNote: state.currentNote,
    persistedNote: state.persistedNote,
  }
}

export function hasCurrentNoteInStore(): boolean {
  const state = getNotesStateSnapshot()
  return Boolean(state.currentNoteId && state.currentNote)
}

export function hasUnsavedChangesInStore(): boolean {
  const { currentNote, persistedNote } = getNotesStateSnapshot()

  if (!currentNote) return false
  if (!persistedNote) return true

  return currentNote.title !== persistedNote.title || currentNote.content !== persistedNote.content
}

export async function loadNoteIntoStore(id: string): Promise<void> {
  await useNotesStore.getState().loadNoteById(id)
}

export async function persistCurrentDraftInStore(): Promise<boolean> {
  return useNotesStore.getState().persistCurrentDraft()
}

type StoreSet = {
  (partial: Partial<NotesState & NotesActions> | ((state: NotesState & NotesActions) => Partial<NotesState & NotesActions>)): void
}

type ApiResult<T> = IpcResponse<T>

async function handleCreate(
  set: StoreSet,
  apiFn: () => Promise<ApiResult<{ note: Note }> | undefined> | undefined,
): Promise<Note | null> {
  set({ isLoading: true, error: null })
  try {
    const result = await apiFn()
    if (result?.ok) {
      const newNote = result.data.note
      logger.info({ id: newNote.id, title: newNote.title }, 'note created')
      set((state) => ({
        notes: [newNote, ...state.notes],
        currentNoteId: newNote.id,
        currentNote: newNote,
        persistedNote: newNote,
        isLoading: false,
      }))
      return newNote
    }

    const msg = getErrorMessage(result?.error, 'Failed to create note')
    logger.warn({ error: msg }, 'createNote failed')
    set({ error: msg, isLoading: false })
    return null
  } catch (error) {
    logger.error({ err: (error as Error).message }, 'createNote error')
    set({ error: (error as Error).message, isLoading: false })
    return null
  }
}

export const useNotesStore = create<NotesState & NotesActions>((set, get) => ({
  notes: [],
  currentNoteId: null,
  currentNote: null,
  persistedNote: null,
  isLoading: false,
  error: null,

  loadNotes: async () => {
    logger.debug({}, 'loadNotes start')
    set({ isLoading: true, error: null })
    try {
      const result = await window.workbench?.listNotes()
      if (result?.ok) {
        logger.debug({ count: result.data.notes.length }, 'loadNotes ok')
        set({ notes: result.data.notes, isLoading: false })
      } else {
        const msg = getErrorMessage(result?.error, 'Failed to load notes')
        logger.warn({ error: msg }, 'loadNotes failed')
        set({ error: msg, isLoading: false })
      }
    } catch (error) {
      logger.error({ err: (error as Error).message }, 'loadNotes error')
      set({ error: (error as Error).message, isLoading: false })
    }
  },

  loadNoteById: async (id: string) => {
    if (get().currentNoteId === id) {
      logger.debug({ id }, 'loadNoteById skip (same id)')
      return
    }

    logger.debug({ id }, 'loadNoteById start')
    set({ isLoading: true, error: null })
    try {
      const result = await window.workbench?.getNote(id)
      if (result?.ok) {
        logger.debug({ id, contentLen: result.data.note.content?.length ?? 0 }, 'loadNoteById ok')
        set({
          currentNoteId: id,
          currentNote: result.data.note,
          persistedNote: result.data.note,
          isLoading: false,
        })
      } else {
        const msg = getErrorMessage(result?.error, 'Failed to load note')
        logger.warn({ id, error: msg }, 'loadNoteById failed')
        set({ error: msg, isLoading: false })
      }
    } catch (error) {
      logger.error({ id, err: (error as Error).message }, 'loadNoteById error')
      set({ error: (error as Error).message, isLoading: false })
    }
  },

  createNote: async (title: string, content = '') => {
    return handleCreate(set, () => window.workbench?.createNote({ title, content }))
  },

  createNoteFromDocument: async (documentId: string, title: string) => {
    return handleCreate(set, () => window.workbench?.createNoteFromDocument(documentId, title))
  },

  updateDraft: (updates) => {
    const { currentNote } = get()
    if (!currentNote) {
      logger.warn({}, 'updateDraft called without currentNote')
      return
    }

    logger.debug({ id: currentNote.id, fields: Object.keys(updates), contentLen: updates.content?.length }, 'updateDraft')
    set({ currentNote: { ...currentNote, ...updates } })
  },

  persistCurrentDraft: async () => {
    const { currentNote } = get()
    if (!currentNote) return true

    logger.debug({ id: currentNote.id, contentLen: currentNote.content.length }, 'persistCurrentDraft start')
    try {
      const result = await window.workbench?.updateNote(currentNote.id, {
        title: currentNote.title,
        content: currentNote.content,
      })

      if (result?.ok) {
        const savedNote = result.data.note
        logger.debug({ id: savedNote.id }, 'persistCurrentDraft ok')
        set((state) => ({
          notes: state.notes.map((note) => (note.id === savedNote.id ? savedNote : note)),
          persistedNote: savedNote,
          error: null,
        }))
        return true
      }

      const msg = getErrorMessage(result?.error, 'Failed to save note')
      logger.warn({ id: currentNote.id, error: msg }, 'persistCurrentDraft failed')
      set({ error: msg })
      return false
    } catch (error) {
      logger.error({ id: currentNote.id, err: (error as Error).message }, 'persistCurrentDraft error')
      set({ error: (error as Error).message })
      return false
    }
  },

  deleteNote: async (id: string) => {
    logger.debug({ id }, 'deleteNote start')
    set({ isLoading: true, error: null })
    try {
      const result = await window.workbench?.deleteNote(id)
      if (result?.ok) {
        const { noteId, deletedKnowledgeDocumentIds, wikiCleanupByDocumentId } = result.data
        logger.info({ id: noteId, deletedKnowledgeCount: deletedKnowledgeDocumentIds.length }, 'deleteNote ok')
        if (wikiCleanupByDocumentId) {
          const trackWikiCleanupScheduleResult = useKnowledgeActionsStore.getState().trackWikiCleanupScheduleResult
          for (const [documentId, cleanup] of Object.entries(wikiCleanupByDocumentId)) {
            trackWikiCleanupScheduleResult(cleanup, documentId)
          }
        }
        if (deletedKnowledgeDocumentIds.length > 0) {
          const remove = new Set(deletedKnowledgeDocumentIds)
          useKnowledgeStore.setState((s) => ({
            documents: s.documents.filter((d) => !remove.has(d.id)),
            pipelineStatusMap: Object.fromEntries(
              Object.entries(s.pipelineStatusMap).filter(([key]) => !remove.has(key)),
            ),
          }))
        }
        set((state) => {
          const nextNotes = state.notes.filter((note) => note.id !== noteId)
          const wasCurrentNote = state.currentNoteId === noteId

          return {
            notes: nextNotes,
            currentNoteId: wasCurrentNote ? null : state.currentNoteId,
            currentNote: wasCurrentNote ? null : state.currentNote,
            persistedNote: wasCurrentNote ? null : state.persistedNote,
            isLoading: false,
          }
        })
      } else {
        const msg = getErrorMessage(result?.error, 'Failed to delete note')
        logger.warn({ id, error: msg }, 'deleteNote failed')
        set({ error: msg, isLoading: false })
      }
    } catch (error) {
      logger.error({ id, err: (error as Error).message }, 'deleteNote error')
      set({ error: (error as Error).message, isLoading: false })
    }
  },

  renameNote: async (id: string, title: string) => {
    const nextTitle = title.trim()
    if (!nextTitle) return false

    const targetNote = get().notes.find((note) => note.id === id)
    if (!targetNote) {
      logger.warn({ id }, 'renameNote target not found')
      set({ error: 'Note not found' })
      return false
    }

    const result = await window.workbench?.updateNote(id, { title: nextTitle })
    if (!result?.ok) {
      const msg = getErrorMessage(result?.error, 'Failed to rename note')
      logger.warn({ id, error: msg }, 'renameNote failed')
      set({ error: msg })
      return false
    }

    const savedNote = result.data.note
    logger.debug({ id, title: nextTitle }, 'renameNote ok')
    set((state) => ({
      notes: state.notes.map((note) => (note.id === id ? savedNote : note)),
      currentNote: state.currentNoteId === id ? savedNote : state.currentNote,
      persistedNote: state.currentNoteId === id ? savedNote : state.persistedNote,
      error: null,
    }))

    return true
  },

  listLinkedDocumentNames: async (noteId: string) => {
    try {
      const result = await window.workbench?.listDocumentsForNote(noteId)
      if (!result?.ok) {
        logger.warn({ noteId, error: getErrorMessage(result?.error, 'Failed to list linked documents') }, 'listLinkedDocumentNames failed')
        return []
      }
      return result.data.documents.map((doc) => (doc.originalName?.trim() ? doc.originalName : '未命名'))
    } catch (error) {
      logger.error({ noteId, err: (error as Error).message }, 'listLinkedDocumentNames error')
      return []
    }
  },

  clearCurrentNote: () => {
    logger.debug({}, 'clearCurrentNote')
    set({ currentNoteId: null, currentNote: null, persistedNote: null, error: null })
  },
}))

export const selectCurrentNote = (s: NotesState & NotesActions) => s.currentNote
export const selectNotesList = (s: NotesState & NotesActions) => s.notes
export const selectIsLoading = (s: NotesState & NotesActions) => s.isLoading
export const selectNotesError = (s: NotesState & NotesActions) => s.error
export const selectHasUnsavedChanges = (s: NotesState & NotesActions) => {
  if (!s.currentNote) return false
  if (!s.persistedNote) return true
  return s.currentNote.title !== s.persistedNote.title || s.currentNote.content !== s.persistedNote.content
}
