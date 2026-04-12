import type { IpcMain } from 'electron'
import { BrowserWindow } from 'electron'
import { IPC_CHANNELS } from '../channels'
import { fail, ok } from '../response'
import * as AnnotationService from '../../services/annotations'
import type {
  AddAnnotationCommentInput,
  CreateAnnotationFromSelectionInput,
  DeleteAnnotationCommentInput,
  ReanchorNoteInput,
  UpdateAnnotationStatusInput,
} from '@/shared/ipc'

export function registerAnnotationsHandlers(ipcMain: IpcMain): void {
  const emitToAll = (channel: string, payload: unknown): void => {
    for (const win of BrowserWindow.getAllWindows()) {
      win.webContents.send(channel, payload)
    }
  }

  ipcMain.handle(IPC_CHANNELS.annotationsListForNote, async (_event, payload?: { noteId?: string }) => {
    if (!payload?.noteId || typeof payload.noteId !== 'string') {
      return fail('INVALID_PAYLOAD', 'noteId is required.')
    }

    try {
      const annotations = AnnotationService.listForNote(payload.noteId)
      return ok({ annotations })
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Unknown error'
      return fail('LIST_ANNOTATIONS_FAILED', msg)
    }
  })

  ipcMain.handle(IPC_CHANNELS.annotationsCreateFromSelection, async (_event, payload?: CreateAnnotationFromSelectionInput) => {
    if (!payload?.noteId || typeof payload.noteId !== 'string') {
      return fail('INVALID_PAYLOAD', 'noteId is required.')
    }
    if (!payload.anchor || payload.anchor.version !== 1) {
      return fail('INVALID_PAYLOAD', 'anchor is required.')
    }

    try {
      const annotation = AnnotationService.createFromSelection(payload)
      emitToAll(IPC_CHANNELS.annotationsStatusChanged, { thread: annotation })
      return ok({ annotation })
    } catch (error) {
      if (error instanceof AnnotationService.AnnotationServiceError) {
        return fail(error.code, error.message)
      }
      const msg = error instanceof Error ? error.message : 'Unknown error'
      return fail('CREATE_ANNOTATION_FAILED', msg)
    }
  })

  ipcMain.handle(IPC_CHANNELS.annotationsAddComment, async (_event, payload?: AddAnnotationCommentInput) => {
    if (!payload?.annotationId || typeof payload.annotationId !== 'string' || typeof payload.body !== 'string') {
      return fail('INVALID_PAYLOAD', 'annotationId and body are required.')
    }

    try {
      const comment = AnnotationService.addComment(payload)
      emitToAll(IPC_CHANNELS.annotationsCommentAppended, { annotationId: payload.annotationId, comment })
      return ok({ comment })
    } catch (error) {
      if (error instanceof AnnotationService.AnnotationServiceError) {
        return fail(error.code, error.message)
      }
      const msg = error instanceof Error ? error.message : 'Unknown error'
      return fail('ADD_ANNOTATION_COMMENT_FAILED', msg)
    }
  })

  ipcMain.handle(IPC_CHANNELS.annotationsUpdateStatus, async (_event, payload?: UpdateAnnotationStatusInput) => {
    if (!payload?.annotationId || (payload.status !== 'resolved' && payload.status !== 'attached')) {
      return fail('INVALID_PAYLOAD', 'annotationId and valid status are required.')
    }

    try {
      const annotation = AnnotationService.updateStatus(payload)
      emitToAll(IPC_CHANNELS.annotationsStatusChanged, { thread: annotation })
      return ok({ annotation })
    } catch (error) {
      if (error instanceof AnnotationService.AnnotationServiceError) {
        return fail(error.code, error.message)
      }
      const msg = error instanceof Error ? error.message : 'Unknown error'
      return fail('UPDATE_ANNOTATION_STATUS_FAILED', msg)
    }
  })

  ipcMain.handle(IPC_CHANNELS.annotationsDeleteComment, async (_event, payload?: DeleteAnnotationCommentInput) => {
    if (!payload?.annotationId || !payload.commentId) {
      return fail('INVALID_PAYLOAD', 'annotationId and commentId are required.')
    }

    try {
      const success = AnnotationService.deleteComment(payload)
      if (!success) {
        return fail('ANNOTATION_COMMENT_NOT_FOUND', 'Annotation comment not found.')
      }
      return ok({ success, annotationId: payload.annotationId, commentId: payload.commentId })
    } catch (error) {
      if (error instanceof AnnotationService.AnnotationServiceError) {
        return fail(error.code, error.message)
      }
      const msg = error instanceof Error ? error.message : 'Unknown error'
      return fail('DELETE_ANNOTATION_COMMENT_FAILED', msg)
    }
  })

  ipcMain.handle(IPC_CHANNELS.annotationsReanchorNote, async (_event, payload?: ReanchorNoteInput) => {
    if (!payload?.noteId || typeof payload.noteId !== 'string') {
      return fail('INVALID_PAYLOAD', 'noteId is required.')
    }

    try {
      const summary = AnnotationService.reanchorNote(payload)
      if (summary.relocated > 0 || summary.orphaned > 0) {
        const threads = AnnotationService.listForNote(payload.noteId)
        for (const thread of threads) {
          if (thread.annotation.status === 'relocated' || thread.annotation.status === 'orphaned') {
            emitToAll(IPC_CHANNELS.annotationsAnchorRelocated, { annotation: thread.annotation })
          }
        }
      }
      return ok({ summary })
    } catch (error) {
      if (error instanceof AnnotationService.AnnotationServiceError) {
        return fail(error.code, error.message)
      }
      const msg = error instanceof Error ? error.message : 'Unknown error'
      return fail('REANCHOR_ANNOTATIONS_FAILED', msg)
    }
  })
}
