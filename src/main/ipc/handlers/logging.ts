import type { App, IpcMain } from 'electron'
import type { DiagnosticBundleInput, RendererLogInput } from '@/shared/ipc'
import { createDiagnosticBundle } from '../../services/logging/DiagnosticBundleService'
import { recordRendererLog } from '../../services/logging/LoggerService'
import { IPC_CHANNELS } from '../channels'
import { fail, ok } from '../response'

export function registerLoggingHandlers(ipcMain: IpcMain, app: App): void {
  ipcMain.on(IPC_CHANNELS.loggingRendererRecord, (_event, input?: RendererLogInput) => {
    if (!input?.module || !input.message) return
    recordRendererLog(input)
  })

  ipcMain.handle(IPC_CHANNELS.loggingDiagnosticsCreate, async (_event, input?: DiagnosticBundleInput) => {
    try {
      const bundle = await createDiagnosticBundle(app, input ?? {})
      return ok({ path: bundle.path })
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error'
      return fail('DIAGNOSTICS_CREATE_FAILED', message)
    }
  })
}
