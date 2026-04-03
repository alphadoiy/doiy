import type { App, IpcMain } from 'electron'
import { registerWindowHandlers } from './handlers/window'
import { registerTabHandlers } from './handlers/tabs'
import { registerKnowledgeHandlers } from './handlers/knowledge'
import { registerThumbnailHandlers } from './handlers/thumbnail'
import { registerNotesHandlers } from './handlers/notes'

export function registerIpc(ipcMain: IpcMain, app: App): void {
  registerWindowHandlers(ipcMain, app)
  registerTabHandlers(ipcMain)
  registerKnowledgeHandlers(ipcMain)
  registerThumbnailHandlers(ipcMain)
  registerNotesHandlers(ipcMain)
}
