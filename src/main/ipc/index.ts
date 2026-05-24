import type { App, IpcMain } from 'electron'
import { registerWindowHandlers } from './handlers/window'
import { registerTabHandlers } from './handlers/tabs'
import { registerKnowledgeHandlers } from './handlers/knowledge'
import { registerThumbnailHandlers } from './handlers/thumbnail'
import { registerNotesHandlers } from './handlers/notes'
import { registerAnnotationsHandlers } from './handlers/annotations'
import { registerSettingsHandlers } from './handlers/settings'
import { registerAgentHandlers } from './handlers/agent'
import { registerAgentSkillHandlers } from './handlers/agentSkills'
import { registerChatHandlers } from './handlers/chat'
import { registerAiEditHandlers } from './handlers/aiEdit'
import { registerRuntimeHandlers } from './handlers/runtime'

export function registerIpc(ipcMain: IpcMain, app: App): void {
  registerWindowHandlers(ipcMain, app)
  registerTabHandlers(ipcMain)
  registerKnowledgeHandlers(ipcMain)
  registerThumbnailHandlers(ipcMain)
  registerNotesHandlers(ipcMain)
  registerAnnotationsHandlers(ipcMain)
  registerSettingsHandlers(ipcMain, app)
  registerAgentHandlers(ipcMain)
  registerAgentSkillHandlers(ipcMain)
  registerChatHandlers(ipcMain, app)
  registerRuntimeHandlers(ipcMain)
  registerAiEditHandlers(ipcMain, app)
}
