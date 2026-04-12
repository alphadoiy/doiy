import { create } from 'zustand'
import type { ProviderSettings } from '@/shared/ipc'

interface SettingsState {
  baseUrl: string
  tokenInput: string
  model: string
  hasToken: boolean
  isLoading: boolean
  isSaving: boolean
  error: string | null
  savedAt: number | null
}

interface SettingsActions {
  load: () => Promise<void>
  setBaseUrl: (value: string) => void
  setTokenInput: (value: string) => void
  setModel: (value: string) => void
  save: () => Promise<boolean>
}

function getErrorMessage(error: { message: string } | string | null | undefined, fallback: string): string {
  if (!error) return fallback
  return typeof error === 'string' ? error : error.message
}

function applySettings(set: (partial: Partial<SettingsState & SettingsActions>) => void, settings: ProviderSettings): void {
  set({
    baseUrl: settings.baseUrl,
    hasToken: settings.hasToken,
  })
}

export const useSettingsStore = create<SettingsState & SettingsActions>((set, get) => ({
  baseUrl: '',
  tokenInput: '',
  model: '',
  hasToken: false,
  isLoading: false,
  isSaving: false,
  error: null,
  savedAt: null,

  load: async () => {
    if (!window.workbench) return

    set({ isLoading: true, error: null })
    try {
      const result = await window.workbench.getProviderSettings()
      if (!result.ok) {
        set({ isLoading: false, error: getErrorMessage(result.error, '加载设置失败') })
        return
      }

      applySettings(set, result.data.settings)

      const modelResult = await window.workbench.getChatModelSettings()
      if (modelResult.ok) {
        set({ model: modelResult.data.settings.model })
      }

      set({ tokenInput: '', isLoading: false, error: null })
    } catch (error) {
      set({ isLoading: false, error: error instanceof Error ? error.message : '加载设置失败' })
    }
  },

  setBaseUrl: (value) => set({ baseUrl: value, error: null }),
  setTokenInput: (value) => set({ tokenInput: value, error: null }),
  setModel: (value) => set({ model: value, error: null }),

  save: async () => {
    if (!window.workbench) return false

    const { baseUrl, tokenInput } = get()
    set({ isSaving: true, error: null })

    try {
      const result = await window.workbench.saveProviderSettings({
        baseUrl,
        token: tokenInput,
      })

      if (!result.ok) {
        set({ isSaving: false, error: getErrorMessage(result.error, '保存设置失败') })
        return false
      }

      applySettings(set, result.data.settings)

      // Sync model to main process
      const { model } = get()
      if (model.trim()) {
        await window.workbench.saveChatModelSettings({ model: model.trim() })
      }

      set({
        tokenInput: '',
        isSaving: false,
        error: null,
        savedAt: Date.now(),
      })
      return true
    } catch (error) {
      set({
        isSaving: false,
        error: error instanceof Error ? error.message : '保存设置失败',
      })
      return false
    }
  },
}))

export const selectSettingsBaseUrl = (s: SettingsState & SettingsActions) => s.baseUrl
export const selectSettingsModel = (s: SettingsState & SettingsActions) => s.model
export const selectSettingsTokenInput = (s: SettingsState & SettingsActions) => s.tokenInput
export const selectSettingsHasToken = (s: SettingsState & SettingsActions) => s.hasToken
export const selectSettingsIsLoading = (s: SettingsState & SettingsActions) => s.isLoading
export const selectSettingsIsSaving = (s: SettingsState & SettingsActions) => s.isSaving
export const selectSettingsError = (s: SettingsState & SettingsActions) => s.error
export const selectSettingsSavedAt = (s: SettingsState & SettingsActions) => s.savedAt
