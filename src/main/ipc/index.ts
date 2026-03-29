import type { App, IpcMain } from 'electron'
import { registerWindowHandlers } from './handlers/window'
import { registerTabHandlers } from './handlers/tabs'

export function registerIpc(ipcMain: IpcMain, app: App): void {
  registerWindowHandlers(ipcMain, app)
  registerTabHandlers(ipcMain)
}
