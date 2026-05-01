import { BrowserWindow, type App, type IpcMain } from 'electron'
import { IPC_CHANNELS } from '../channels'
import { fail, ok } from '../response'
import {
  loadChatModelSettings,
  loadEmbeddingSettings,
  loadProviderSettings,
  saveChatModelSettings,
  saveEmbeddingSettings,
  saveProviderSettings,
} from '../../services/preferences/PreferenceService'
import type {
  SettingsChangedPayload,
  UpdateChatModelSettingsInput,
  UpdateEmbeddingSettingsInput,
  UpdateProviderSettingsInput,
} from '@/shared/ipc'
import { syncAgentWorkerProviderToken } from '../../workers/WorkerManager'

export function registerSettingsHandlers(ipcMain: IpcMain, app: App): void {
  const emitSettingsChanged = (payload: SettingsChangedPayload): void => {
    for (const window of BrowserWindow.getAllWindows()) {
      const webContents = window.webContents
      if (webContents.isDestroyed()) continue
      webContents.send(IPC_CHANNELS.settingsChanged, payload)
    }
  }

  ipcMain.handle(IPC_CHANNELS.settingsGetProvider, async () => {
    try {
      const settings = loadProviderSettings(app)
      return ok({ settings })
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error'
      return fail('GET_PROVIDER_SETTINGS_FAILED', message)
    }
  })

  ipcMain.handle(IPC_CHANNELS.settingsSaveProvider, async (_event, input: UpdateProviderSettingsInput) => {
    if (!input || typeof input.baseUrl !== 'string') {
      return fail('INVALID_PAYLOAD', 'Payload.baseUrl must be a string.')
    }

    try {
      const settings = saveProviderSettings(app, input)
      await syncAgentWorkerProviderToken(app)
      emitSettingsChanged({ provider: settings })
      return ok({ settings })
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error'
      const code = message === 'Base URL must use http or https.' ? 'INVALID_BASE_URL' : 'SAVE_PROVIDER_SETTINGS_FAILED'
      return fail(code, message)
    }
  })

  ipcMain.handle(IPC_CHANNELS.settingsGetChatModel, async () => {
    try {
      const settings = loadChatModelSettings(app)
      return ok({ settings })
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error'
      return fail('GET_CHAT_MODEL_SETTINGS_FAILED', message)
    }
  })

  ipcMain.handle(IPC_CHANNELS.settingsSaveChatModel, async (_event, input: UpdateChatModelSettingsInput) => {
    if (!input || typeof input.model !== 'string') {
      return fail('INVALID_PAYLOAD', 'Payload.model must be a string.')
    }

    try {
      const settings = saveChatModelSettings(app, input)
      emitSettingsChanged({ chatModel: settings })
      return ok({ settings })
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error'
      const code = message === 'Model is required.' ? 'INVALID_MODEL' : 'SAVE_CHAT_MODEL_SETTINGS_FAILED'
      return fail(code, message)
    }
  })

  ipcMain.handle(IPC_CHANNELS.settingsGetEmbedding, async () => {
    try {
      const settings = loadEmbeddingSettings(app)
      return ok({ settings })
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error'
      return fail('GET_EMBEDDING_SETTINGS_FAILED', message)
    }
  })

  ipcMain.handle(IPC_CHANNELS.settingsSaveEmbedding, async (_event, input: UpdateEmbeddingSettingsInput) => {
    if (!input || typeof input.baseUrl !== 'string' || typeof input.model !== 'string') {
      return fail('INVALID_PAYLOAD', 'Payload.baseUrl and payload.model must be strings.')
    }

    try {
      const settings = saveEmbeddingSettings(app, input)
      emitSettingsChanged({ embedding: settings })
      return ok({ settings })
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error'
      const code = message === 'Base URL must use http or https.'
        ? 'INVALID_BASE_URL'
        : message === 'Embedding model is required.'
          ? 'INVALID_EMBEDDING_MODEL'
          : 'SAVE_EMBEDDING_SETTINGS_FAILED'
      return fail(code, message)
    }
  })
}
