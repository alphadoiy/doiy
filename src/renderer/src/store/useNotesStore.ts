import { create } from 'zustand'
import type { IpcResponse, Note } from '@/shared/ipc'
export type { Note } from '@/shared/ipc'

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
      set((state) => ({
        notes: [newNote, ...state.notes],
        currentNoteId: newNote.id,
        currentNote: newNote,
        persistedNote: newNote,
        isLoading: false,
      }))
      return newNote
    }

    set({ error: getErrorMessage(result?.error, 'Failed to create note'), isLoading: false })
    return null
  } catch (error) {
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
    set({ isLoading: true, error: null })
    try {
      const result = await window.workbench?.listNotes()
      if (result?.ok) {
        set({ notes: result.data.notes, isLoading: false })
      } else {
        set({ error: getErrorMessage(result?.error, 'Failed to load notes'), isLoading: false })
      }
    } catch (error) {
      set({ error: (error as Error).message, isLoading: false })
    }
  },

  loadNoteById: async (id: string) => {
    if (get().currentNoteId === id) return

    set({ isLoading: true, error: null })
    try {
      const result = await window.workbench?.getNote(id)
      if (result?.ok) {
        set({
          currentNoteId: id,
          currentNote: result.data.note,
          persistedNote: result.data.note,
          isLoading: false,
        })
      } else {
        set({ error: getErrorMessage(result?.error, 'Failed to load note'), isLoading: false })
      }
    } catch (error) {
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
    if (!currentNote) return

    set({ currentNote: { ...currentNote, ...updates } })
  },

  persistCurrentDraft: async () => {
    const { currentNote } = get()
    if (!currentNote) return true

    try {
      const result = await window.workbench?.updateNote(currentNote.id, {
        title: currentNote.title,
        content: currentNote.content,
      })

      if (result?.ok) {
        const savedNote = result.data.note
        set((state) => ({
          notes: state.notes.map((note) => (note.id === savedNote.id ? savedNote : note)),
          currentNote: savedNote,
          persistedNote: savedNote,
          error: null,
        }))
        return true
      }

      set({ error: getErrorMessage(result?.error, 'Failed to save note') })
      return false
    } catch (error) {
      set({ error: (error as Error).message })
      return false
    }
  },

  deleteNote: async (id: string) => {
    set({ isLoading: true, error: null })
    try {
      const result = await window.workbench?.deleteNote(id)
      if (result?.ok) {
        const { noteId } = result.data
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
        set({ error: getErrorMessage(result?.error, 'Failed to delete note'), isLoading: false })
      }
    } catch (error) {
      set({ error: (error as Error).message, isLoading: false })
    }
  },

  renameNote: async (id: string, title: string) => {
    const nextTitle = title.trim()
    if (!nextTitle) return false

    const targetNote = get().notes.find((note) => note.id === id)
    if (!targetNote) {
      set({ error: 'Note not found' })
      return false
    }

    const result = await window.workbench?.updateNote(id, { title: nextTitle })
    if (!result?.ok) {
      set({ error: getErrorMessage(result?.error, 'Failed to rename note') })
      return false
    }

    const savedNote = result.data.note
    set((state) => ({
      notes: state.notes.map((note) => (note.id === id ? savedNote : note)),
      currentNote: state.currentNoteId === id ? savedNote : state.currentNote,
      persistedNote: state.currentNoteId === id ? savedNote : state.persistedNote,
      error: null,
    }))

    return true
  },

  clearCurrentNote: () => {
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
