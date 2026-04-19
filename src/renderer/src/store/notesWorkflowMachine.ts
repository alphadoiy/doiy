import { assign, createMachine, fromPromise, type ActorRefFrom, type SnapshotFrom } from 'xstate'

export type NotesWorkflowStatus = 'idle' | 'loading' | 'dirty' | 'saving' | 'saved' | 'error'

export interface NotesWorkflowContext {
  pendingSelectionId: string | null
  errorMessage: string | null
  lastSavedAt: number | null
  hasPendingEdits: boolean
}

export type NotesWorkflowEvent =
  | { type: 'BOOT' }
  | { type: 'NOTES_LOADED' }
  | { type: 'SWITCH_NOTE_REQUEST'; noteId: string }
  | { type: 'EDIT_TITLE' }
  | { type: 'EDIT_CONTENT' }
  | { type: 'REQUEST_SAVE' }
  | { type: 'RETRY_SAVE' }

export interface NotesWorkflowInput {
  hasCurrentNote: () => boolean
  hasUnsavedChanges: () => boolean
  loadNote: (noteId: string) => Promise<void>
  saveCurrentDraft: () => Promise<boolean>
}

const AUTOSAVE_DELAY_MS = 1200
const SAVE_SUCCESS_FLASH_MS = 1500

/** Shared actor for both `saving` and `savingBeforeSwitch` states */
const createSaveDraftActor = (saveCurrentDraft: () => Promise<boolean>) =>
  fromPromise(async () => {
    const ok = await saveCurrentDraft()
    if (!ok) throw new Error('保存失败')
    return true
  })

export function createNotesWorkflowMachine(input: NotesWorkflowInput) {
  return createMachine({
    id: 'notesWorkflow',
    types: {} as {
      context: NotesWorkflowContext
      events: NotesWorkflowEvent
    },
    context: {
      pendingSelectionId: null,
      errorMessage: null,
      lastSavedAt: null,
      hasPendingEdits: false,
    },
    initial: 'idle',
    states: {
      idle: {
        on: {
          BOOT: { target: 'loading' },
          NOTES_LOADED: {
            target: 'idle',
            actions: assign({ errorMessage: null }),
          },
          SWITCH_NOTE_REQUEST: [
            {
              guard: () => !input.hasCurrentNote(),
              target: 'loadingSelection',
              actions: assign({ pendingSelectionId: ({ event }) => event.noteId }),
            },
            {
              guard: () => input.hasUnsavedChanges(),
              target: 'savingBeforeSwitch',
              actions: assign({ pendingSelectionId: ({ event }) => event.noteId }),
            },
            {
              target: 'loadingSelection',
              actions: assign({ pendingSelectionId: ({ event }) => event.noteId }),
            },
          ],
          EDIT_TITLE: {
            target: 'autosavePending',
            actions: assign({ errorMessage: null }),
          },
          EDIT_CONTENT: {
            target: 'autosavePending',
            actions: assign({ errorMessage: null }),
          },
          REQUEST_SAVE: {
            guard: () => input.hasCurrentNote() && input.hasUnsavedChanges(),
            target: 'saving',
            actions: assign({ errorMessage: null }),
          },
        },
      },
      loading: {
        on: {
          NOTES_LOADED: {
            target: 'idle',
            actions: assign({ errorMessage: null }),
          },
        },
      },
      autosavePending: {
        after: {
          [AUTOSAVE_DELAY_MS]: {
            guard: () => input.hasCurrentNote() && input.hasUnsavedChanges(),
            target: 'saving',
          },
        },
        on: {
          EDIT_TITLE: {
            target: 'autosavePending',
            reenter: true,
            actions: assign({ errorMessage: null }),
          },
          EDIT_CONTENT: {
            target: 'autosavePending',
            reenter: true,
            actions: assign({ errorMessage: null }),
          },
          REQUEST_SAVE: {
            target: 'saving',
            actions: assign({ errorMessage: null }),
          },
          SWITCH_NOTE_REQUEST: {
            target: 'savingBeforeSwitch',
            actions: assign({ pendingSelectionId: ({ event }) => event.noteId }),
          },
        },
      },
      saving: {
        invoke: {
          src: createSaveDraftActor(input.saveCurrentDraft),
          onDone: [
            {
              guard: ({ context }) => context.hasPendingEdits,
              target: 'autosavePending',
              actions: assign({
                hasPendingEdits: false,
                errorMessage: null,
                lastSavedAt: () => Date.now(),
              }),
            },
            {
              target: 'saved',
              actions: assign({
                errorMessage: null,
                lastSavedAt: () => Date.now(),
              }),
            },
          ],
          onError: {
            target: 'error',
            actions: assign({
              hasPendingEdits: false,
              errorMessage: ({ event }) => event.error instanceof Error ? event.error.message : '保存失败',
            }),
          },
        },
        on: {
          EDIT_TITLE: {
            actions: assign({ hasPendingEdits: true }),
          },
          EDIT_CONTENT: {
            actions: assign({ hasPendingEdits: true }),
          },
          SWITCH_NOTE_REQUEST: {
            actions: assign({ pendingSelectionId: ({ event }) => event.noteId }),
          },
        },
      },
      savingBeforeSwitch: {
        invoke: {
          src: createSaveDraftActor(input.saveCurrentDraft),
          onDone: [
            {
              guard: ({ context }) => Boolean(context.pendingSelectionId),
              target: 'loadingSelection',
              actions: assign({
                hasPendingEdits: false,
                errorMessage: null,
                lastSavedAt: () => Date.now(),
              }),
            },
            {
              target: 'saved',
              actions: assign({
                hasPendingEdits: false,
                errorMessage: null,
                lastSavedAt: () => Date.now(),
              }),
            },
          ],
          onError: {
            target: 'error',
            actions: assign({
              hasPendingEdits: false,
              errorMessage: ({ event }) => event.error instanceof Error ? event.error.message : '保存失败',
            }),
          },
        },
        on: {
          EDIT_TITLE: {
            actions: assign({ hasPendingEdits: true }),
          },
          EDIT_CONTENT: {
            actions: assign({ hasPendingEdits: true }),
          },
          SWITCH_NOTE_REQUEST: {
            actions: assign({ pendingSelectionId: ({ event }) => event.noteId }),
          },
        },
      },
      loadingSelection: {
        invoke: {
          src: fromPromise(async ({ input: actorInput }: { input: { noteId: string | null } }) => {
            if (!actorInput.noteId) return
            await input.loadNote(actorInput.noteId)
          }),
          input: ({ context }) => ({ noteId: context.pendingSelectionId }),
          onDone: {
            target: 'idle',
            actions: assign({
              pendingSelectionId: null,
              errorMessage: null,
            }),
          },
          onError: {
            target: 'error',
            actions: assign({
              errorMessage: ({ event }) => event.error instanceof Error ? event.error.message : '笔记加载失败',
            }),
          },
        },
      },
      saved: {
        after: {
          [SAVE_SUCCESS_FLASH_MS]: [
            {
              guard: () => input.hasUnsavedChanges(),
              target: 'autosavePending',
            },
            { target: 'idle' },
          ],
        },
        on: {
          EDIT_TITLE: {
            target: 'autosavePending',
            actions: assign({ errorMessage: null }),
          },
          EDIT_CONTENT: {
            target: 'autosavePending',
            actions: assign({ errorMessage: null }),
          },
          SWITCH_NOTE_REQUEST: {
            target: 'loadingSelection',
            actions: assign({ pendingSelectionId: ({ event }) => event.noteId }),
          },
        },
      },
      error: {
        on: {
          RETRY_SAVE: {
            guard: () => input.hasCurrentNote(),
            target: 'saving',
          },
          EDIT_TITLE: {
            target: 'autosavePending',
            actions: assign({ errorMessage: null }),
          },
          EDIT_CONTENT: {
            target: 'autosavePending',
            actions: assign({ errorMessage: null }),
          },
          SWITCH_NOTE_REQUEST: {
            target: 'savingBeforeSwitch',
            actions: assign({ pendingSelectionId: ({ event }) => event.noteId }),
          },
        },
      },
    },
  })
}

export type NotesWorkflowMachine = ReturnType<typeof createNotesWorkflowMachine>
export type NotesWorkflowActorRef = ActorRefFrom<NotesWorkflowMachine>
export type NotesWorkflowSnapshot = SnapshotFrom<NotesWorkflowMachine>

export function getNotesWorkflowStatus(value: string): NotesWorkflowStatus {
  switch (value) {
    case 'loading':
    case 'loadingSelection':
      return 'loading'
    case 'autosavePending':
      return 'dirty'
    case 'saving':
    case 'savingBeforeSwitch':
      return 'saving'
    case 'saved':
      return 'saved'
    case 'error':
      return 'error'
    default:
      return 'idle'
  }
}
