import { create } from 'zustand'
import type {
  AddAnnotationCommentInput,
  Annotation,
  AnnotationThread,
  AnchorPayloadV1,
  CreateAnnotationFromSelectionInput,
  ReanchorSummary,
} from '@/shared/ipc'

interface AnnotationsState {
  threadsByNoteId: Record<string, AnnotationThread[]>
  activeAnnotationId: string | null
  isSyncing: boolean
  error: string | null
  lastReanchorSummary: ReanchorSummary | null
  isSubscribed: boolean
}

interface AnnotationsActions {
  loadThreads: (noteId: string) => Promise<void>
  createFromSelection: (noteId: string, anchor: AnchorPayloadV1, draftComment?: string) => Promise<AnnotationThread | null>
  addComment: (annotationId: string, body: string) => Promise<boolean>
  resolve: (annotationId: string) => Promise<boolean>
  reopen: (annotationId: string) => Promise<boolean>
  deleteComment: (annotationId: string, commentId: string) => Promise<boolean>
  requestReanchor: (noteId: string) => Promise<ReanchorSummary | null>
  setActiveAnnotationId: (annotationId: string | null) => void
  subscribeAnnotationEvents: () => () => void
}

let cleanupStatusChanged: (() => void) | null = null
let cleanupCommentAppended: (() => void) | null = null
let cleanupAnchorRelocated: (() => void) | null = null
const EMPTY_THREADS: AnnotationThread[] = []

function upsertThread(threads: AnnotationThread[], nextThread: AnnotationThread): AnnotationThread[] {
  const index = threads.findIndex((thread) => thread.annotation.id === nextThread.annotation.id)
  if (index < 0) {
    return [nextThread, ...threads].sort((a, b) => b.annotation.updatedAt - a.annotation.updatedAt)
  }

  const nextThreads = [...threads]
  nextThreads[index] = nextThread
  return nextThreads.sort((a, b) => b.annotation.updatedAt - a.annotation.updatedAt)
}

function updateThreadInState(
  state: AnnotationsState,
  noteId: string,
  annotationId: string,
  updater: (thread: AnnotationThread) => AnnotationThread
): Record<string, AnnotationThread[]> {
  const threads = state.threadsByNoteId[noteId] ?? []
  return {
    ...state.threadsByNoteId,
    [noteId]: threads.map((thread) => (thread.annotation.id === annotationId ? updater(thread) : thread)),
  }
}

function findNoteIdByAnnotation(state: AnnotationsState, annotationId: string): string | null {
  for (const [noteId, threads] of Object.entries(state.threadsByNoteId)) {
    if (threads.some((thread) => thread.annotation.id === annotationId)) {
      return noteId
    }
  }
  return null
}

export const useAnnotationsStore = create<AnnotationsState & AnnotationsActions>((set, get) => ({
  threadsByNoteId: {},
  activeAnnotationId: null,
  isSyncing: false,
  error: null,
  lastReanchorSummary: null,
  isSubscribed: false,

  loadThreads: async (noteId: string) => {
    const api = window.workbench
    if (!api) return

    set({ isSyncing: true, error: null })
    try {
      const result = await api.listAnnotationsForNote(noteId)
      if (!result.ok) {
        set({ error: result.error.message, isSyncing: false })
        return
      }

      set((state) => ({
        threadsByNoteId: {
          ...state.threadsByNoteId,
          [noteId]: result.data.annotations,
        },
        isSyncing: false,
        error: null,
      }))
    } catch (error) {
      set({ error: error instanceof Error ? error.message : 'Failed to load annotations', isSyncing: false })
    }
  },

  createFromSelection: async (noteId: string, anchor: AnchorPayloadV1, draftComment?: string) => {
    const api = window.workbench
    if (!api) return null

    const input: CreateAnnotationFromSelectionInput = { noteId, anchor, draftComment }
    const result = await api.createAnnotationFromSelection(input)
    if (!result.ok) {
      set({ error: result.error.message })
      return null
    }

    const thread = result.data.annotation
    set((state) => ({
      threadsByNoteId: {
        ...state.threadsByNoteId,
        [noteId]: upsertThread(state.threadsByNoteId[noteId] ?? [], thread),
      },
      activeAnnotationId: thread.annotation.id,
      error: null,
    }))
    return thread
  },

  addComment: async (annotationId: string, body: string) => {
    const api = window.workbench
    if (!api) return false

    const result = await api.addAnnotationComment({ annotationId, body } as AddAnnotationCommentInput)
    if (!result.ok) {
      set({ error: result.error.message })
      return false
    }

    const noteId = findNoteIdByAnnotation(get(), annotationId)
    if (!noteId) {
      set({ error: null })
      return true
    }

    set((state) => ({
      threadsByNoteId: updateThreadInState(state, noteId, annotationId, (thread) => ({
        ...thread,
        annotation: {
          ...thread.annotation,
          updatedAt: result.data.comment.updatedAt,
        },
        comments: [...thread.comments, result.data.comment],
      })),
      error: null,
    }))

    return true
  },

  resolve: async (annotationId: string) => {
    const api = window.workbench
    if (!api) return false

    const result = await api.updateAnnotationStatus({ annotationId, status: 'resolved' })
    if (!result.ok) {
      set({ error: result.error.message })
      return false
    }

    const noteId = result.data.annotation.annotation.noteId
    set((state) => ({
      threadsByNoteId: {
        ...state.threadsByNoteId,
        [noteId]: upsertThread(state.threadsByNoteId[noteId] ?? [], result.data.annotation),
      },
      error: null,
    }))

    return true
  },

  reopen: async (annotationId: string) => {
    const api = window.workbench
    if (!api) return false

    const result = await api.updateAnnotationStatus({ annotationId, status: 'attached' })
    if (!result.ok) {
      set({ error: result.error.message })
      return false
    }

    const noteId = result.data.annotation.annotation.noteId
    set((state) => ({
      threadsByNoteId: {
        ...state.threadsByNoteId,
        [noteId]: upsertThread(state.threadsByNoteId[noteId] ?? [], result.data.annotation),
      },
      error: null,
    }))

    return true
  },

  deleteComment: async (annotationId: string, commentId: string) => {
    const api = window.workbench
    if (!api) return false

    const result = await api.deleteAnnotationComment({ annotationId, commentId })
    if (!result.ok) {
      set({ error: result.error.message })
      return false
    }

    const noteId = findNoteIdByAnnotation(get(), annotationId)
    if (!noteId) {
      set({ error: null })
      return true
    }

    set((state) => ({
      threadsByNoteId: updateThreadInState(state, noteId, annotationId, (thread) => ({
        ...thread,
        comments: thread.comments.filter((comment) => comment.id !== commentId),
      })),
      error: null,
    }))

    return true
  },

  requestReanchor: async (noteId: string) => {
    const api = window.workbench
    if (!api) return null

    const result = await api.reanchorAnnotationsForNote({ noteId })
    if (!result.ok) {
      set({ error: result.error.message })
      return null
    }

    await get().loadThreads(noteId)
    set({ lastReanchorSummary: result.data.summary, error: null })
    return result.data.summary
  },

  setActiveAnnotationId: (annotationId: string | null) => {
    set({ activeAnnotationId: annotationId })
  },

  subscribeAnnotationEvents: () => {
    const api = window.workbench
    if (!api) return () => {}
    if (get().isSubscribed) return () => {}

    cleanupStatusChanged = api.onAnnotationStatusChanged((payload) => {
      const noteId = payload.thread.annotation.noteId
      set((state) => ({
        threadsByNoteId: {
          ...state.threadsByNoteId,
          [noteId]: upsertThread(state.threadsByNoteId[noteId] ?? [], payload.thread),
        },
      }))
    })

    cleanupCommentAppended = api.onAnnotationCommentAppended((payload) => {
      set((state) => {
        const noteId = findNoteIdByAnnotation(state, payload.annotationId)
        if (!noteId) {
          return state
        }

        return {
          threadsByNoteId: updateThreadInState(state, noteId, payload.annotationId, (thread) => ({
            ...thread,
            annotation: {
              ...thread.annotation,
              updatedAt: payload.comment.updatedAt,
            },
            comments: thread.comments.some((comment) => comment.id === payload.comment.id)
              ? thread.comments
              : [...thread.comments, payload.comment],
          })),
        }
      })
    })

    cleanupAnchorRelocated = api.onAnnotationAnchorRelocated((payload) => {
      set((state) => {
        const noteId = payload.annotation.noteId
        const threads = state.threadsByNoteId[noteId] ?? []
        return {
          threadsByNoteId: {
            ...state.threadsByNoteId,
            [noteId]: threads.map((thread) =>
              thread.annotation.id === payload.annotation.id
                ? { ...thread, annotation: payload.annotation }
                : thread
            ),
          },
        }
      })
    })

    set({ isSubscribed: true })

    return () => {
      cleanupStatusChanged?.()
      cleanupCommentAppended?.()
      cleanupAnchorRelocated?.()
      cleanupStatusChanged = null
      cleanupCommentAppended = null
      cleanupAnchorRelocated = null
      set({ isSubscribed: false })
    }
  },
}))

export const selectThreadsForCurrentNote = (noteId: string | null) => (state: AnnotationsState & AnnotationsActions) =>
  noteId ? state.threadsByNoteId[noteId] ?? EMPTY_THREADS : EMPTY_THREADS

export const selectActiveAnnotation = (state: AnnotationsState & AnnotationsActions): Annotation | null => {
  if (!state.activeAnnotationId) {
    return null
  }

  for (const threads of Object.values(state.threadsByNoteId)) {
    const match = threads.find((thread) => thread.annotation.id === state.activeAnnotationId)
    if (match) {
      return match.annotation
    }
  }

  return null
}

export const selectAnnotationError = (state: AnnotationsState & AnnotationsActions) => state.error
