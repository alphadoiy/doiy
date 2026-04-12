import type { App, IpcMain } from 'electron'
import { IPC_CHANNELS } from '../channels'
import { fail, ok } from '../response'
import {
  loadChatModelSettings,
  loadProviderSettings,
  saveChatModelSettings,
  saveProviderSettings,
} from '../../services/preferences/PreferenceService'
import type { UpdateChatModelSettingsInput, UpdateProviderSettingsInput } from '@/shared/ipc'

export function registerSettingsHandlers(ipcMain: IpcMain, app: App): void {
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
      return ok({ settings })
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error'
      const code = message === 'Model is required.' ? 'INVALID_MODEL' : 'SAVE_CHAT_MODEL_SETTINGS_FAILED'
      return fail(code, message)
    }
  })
}
