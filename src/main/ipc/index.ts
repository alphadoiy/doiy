import type { App, IpcMain } from 'electron'
import { registerWindowHandlers } from './handlers/window'
import { registerTabHandlers } from './handlers/tabs'
import { registerKnowledgeHandlers } from './handlers/knowledge'
import { registerThumbnailHandlers } from './handlers/thumbnail'
import { registerNotesHandlers } from './handlers/notes'
import { registerAnnotationsHandlers } from './handlers/annotations'
import { registerSettingsHandlers } from './handlers/settings'
import { registerSkillHandlers } from './handlers/skills'
import { registerAgentHandlers } from './handlers/agent'
import { registerChatHandlers } from './handlers/chat'
import { registerAiEditHandlers } from './handlers/aiEdit'
import { registerRuntimeHandlers } from './handlers/runtime'
import { registerArtifactHandlers } from './handlers/artifacts'
import { registerLoggingHandlers } from './handlers/logging'
import { instrumentIpcMain } from './instrumentation'

export function registerIpc(ipcMain: IpcMain, app: App): void {
  instrumentIpcMain(ipcMain)
  registerLoggingHandlers(ipcMain, app)
  registerWindowHandlers(ipcMain, app)
  registerTabHandlers(ipcMain)
  registerArtifactHandlers(ipcMain, app)
  registerKnowledgeHandlers(ipcMain)
  registerThumbnailHandlers(ipcMain)
  registerNotesHandlers(ipcMain)
  registerAnnotationsHandlers(ipcMain)
  registerSettingsHandlers(ipcMain, app)
  registerSkillHandlers(ipcMain)
  registerAgentHandlers(ipcMain)
  registerChatHandlers(ipcMain, app)
  registerRuntimeHandlers(ipcMain)
  registerAiEditHandlers(ipcMain, app)
}
