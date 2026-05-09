import type { App, IpcMain, WebContents } from 'electron'
import { IPC_CHANNELS } from '../channels'
import { initAiEditService, startAiEdit, cancelAiEdit, respondClarify, respondPlanReview } from '../../services/aiEdit/AiEditService'
import type {
  AiEditRequest,
  AiEditStreamEvent,
  AiEditClarifyResponse,
  AiEditPlanReviewResponse,
  IpcResponse,
  StartAiEditResult,
  CancelAiEditResult,
} from '@/shared/ipc'

export function registerAiEditHandlers(ipcMain: IpcMain, app: App): void {
  initAiEditService(app)

  const subscribers = new Set<WebContents>()

  function emitToSubscribers(event: AiEditStreamEvent): void {
    for (const wc of subscribers) {
      if (wc.isDestroyed()) {
        subscribers.delete(wc)
        continue
      }
      wc.send(IPC_CHANNELS.aiEditStreamEvent, event)
    }
  }

  ipcMain.handle(IPC_CHANNELS.aiEditStart, async (event, input: AiEditRequest): Promise<IpcResponse<StartAiEditResult>> => {
    try {
      subscribers.add(event.sender)
      const result = await startAiEdit(input, emitToSubscribers)
      return { ok: true, data: result, error: null }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      return { ok: false, data: null, error: { code: 'AI_EDIT_START_FAILED', message } }
    }
  })

  ipcMain.handle(IPC_CHANNELS.aiEditCancel, async (_event, input: { streamId: string }): Promise<IpcResponse<CancelAiEditResult>> => {
    const success = cancelAiEdit(input.streamId)
    return { ok: true, data: { success, streamId: input.streamId }, error: null }
  })

  ipcMain.handle(IPC_CHANNELS.aiEditClarifyResponse, async (_event, input: AiEditClarifyResponse): Promise<IpcResponse<{ ok: boolean }>> => {
    const success = respondClarify(input.questionId, input)
    return { ok: true, data: { ok: success }, error: null }
  })

  ipcMain.handle(IPC_CHANNELS.aiEditPlanReviewResponse, async (_event, input: AiEditPlanReviewResponse): Promise<IpcResponse<{ ok: boolean }>> => {
    const success = respondPlanReview(input.planId, input)
    return { ok: true, data: { ok: success }, error: null }
  })
}
