import type { IpcMain } from 'electron'
import { IPC_CHANNELS } from '../channels'
import { fail, ok } from '../response'
import * as NoteService from '../../services/notes'
import type { CreateNoteInput, UpdateNoteInput, WikiCleanupScheduleResult } from '@/shared/ipc'
import { getDocumentsByNoteId } from '../../services/knowledge'
import { scheduleNoteLinkedDocumentIngest } from '../../services/retrieval'
import { deleteKnowledgeDocument } from '../../services/knowledge/KnowledgeDeletionService'

export function registerNotesHandlers(ipcMain: IpcMain): void {
  ipcMain.handle(IPC_CHANNELS.notesList, async () => {
    try {
      const notes = NoteService.listNotes()
      return ok({ notes })
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Unknown error'
      return fail('LIST_NOTES_FAILED', msg)
    }
  })

  ipcMain.handle(IPC_CHANNELS.notesGet, async (_event, id: string) => {
    if (!id) {
      return fail('INVALID_PAYLOAD', 'Note ID is required.')
    }

    try {
      const note = NoteService.getNote(id)
      if (!note) {
        return fail('NOTE_NOT_FOUND', 'Note not found')
      }
      return ok({ note })
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Unknown error'
      return fail('GET_NOTE_FAILED', msg)
    }
  })

  ipcMain.handle(IPC_CHANNELS.notesCreate, async (_event, input: CreateNoteInput) => {
    if (!input?.title || typeof input.title !== 'string') {
      return fail('INVALID_PAYLOAD', 'Note title is required.')
    }

    try {
      const note = NoteService.createNote(input)
      return ok({ note })
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Unknown error'
      return fail('CREATE_NOTE_FAILED', msg)
    }
  })

  ipcMain.handle(IPC_CHANNELS.notesUpdate, async (_event, id: string, input: UpdateNoteInput) => {
    if (!id) {
      return fail('INVALID_PAYLOAD', 'Note ID is required.')
    }
    if (!input || (input.title === undefined && input.content === undefined)) {
      return fail('INVALID_PAYLOAD', 'Note update payload is required.')
    }

    try {
      const note = NoteService.updateNote(id, input)
      if (!note) {
        return fail('NOTE_NOT_FOUND', 'Note not found')
      }
      if (input.content !== undefined) {
        await scheduleNoteLinkedDocumentIngest(id)
      }
      return ok({ note })
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Unknown error'
      return fail('UPDATE_NOTE_FAILED', msg)
    }
  })

  ipcMain.handle(IPC_CHANNELS.notesDelete, async (_event, id: string) => {
    if (!id) {
      return fail('INVALID_PAYLOAD', 'Note ID is required.')
    }

    try {
      const linkedKnowledgeDocs = getDocumentsByNoteId(id)
      const deletedKnowledgeDocumentIds: string[] = []
      const wikiCleanupByDocumentId: Record<string, WikiCleanupScheduleResult> = {}
      for (const doc of linkedKnowledgeDocs) {
        const deletion = await deleteKnowledgeDocument(doc.id, 'note-delete')
        if (deletion.success) {
          deletedKnowledgeDocumentIds.push(doc.id)
        }
        wikiCleanupByDocumentId[doc.id] = deletion.wikiCleanup
      }

      const success = NoteService.deleteNote(id)
      if (!success) {
        return fail('NOTE_NOT_FOUND', 'Note not found')
      }
      return ok({ success: true, noteId: id, deletedKnowledgeDocumentIds, wikiCleanupByDocumentId })
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Unknown error'
      return fail('DELETE_NOTE_FAILED', msg)
    }
  })

  ipcMain.handle(IPC_CHANNELS.notesCreateFromDocument, async (_event, documentId: string, title: string) => {
    if (!documentId || !title) {
      return fail('INVALID_PAYLOAD', 'Document ID and title are required.')
    }

    try {
      const note = NoteService.createNoteFromDocument(documentId, title)
      return ok({ note })
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Unknown error'
      return fail('CREATE_NOTE_FROM_DOCUMENT_FAILED', msg)
    }
  })

  ipcMain.handle(IPC_CHANNELS.notesGetForDocument, async (_event, documentId: string) => {
    if (!documentId) {
      return fail('INVALID_PAYLOAD', 'Document ID is required.')
    }

    try {
      const notes = NoteService.getNotesForDocument(documentId)
      return ok({ notes })
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Unknown error'
      return fail('GET_DOCUMENT_NOTES_FAILED', msg)
    }
  })
}
