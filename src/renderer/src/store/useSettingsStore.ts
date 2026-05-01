import { create } from 'zustand'
import type { EmbeddingSettings, ProviderSettings, SettingsChangedPayload } from '@/shared/ipc'

let releaseSettingsChangedSubscription: (() => void) | null = null

interface SettingsState {
  providerName: string
  baseUrl: string
  tokenInput: string
  model: string
  hasToken: boolean
  embeddingBaseUrl: string
  embeddingModel: string
  embeddingTokenInput: string
  embeddingHasToken: boolean
  embeddingDimensions: string
  isLoading: boolean
  isSaving: boolean
  error: string | null
  savedAt: number | null
}

interface SettingsActions {
  load: () => Promise<void>
  setProviderName: (value: string) => void
  setBaseUrl: (value: string) => void
  setTokenInput: (value: string) => void
  setModel: (value: string) => void
  setEmbeddingBaseUrl: (value: string) => void
  setEmbeddingModel: (value: string) => void
  setEmbeddingTokenInput: (value: string) => void
  setEmbeddingDimensions: (value: string) => void
  save: () => Promise<boolean>
}

function getErrorMessage(error: { message: string } | string | null | undefined, fallback: string): string {
  if (!error) return fallback
  return typeof error === 'string' ? error : error.message
}

function applyProviderSettings(set: (partial: Partial<SettingsState & SettingsActions>) => void, settings: ProviderSettings): void {
  set({
    providerName: settings.providerName,
    baseUrl: settings.baseUrl,
    hasToken: settings.hasToken,
  })
}

function applyEmbeddingSettings(set: (partial: Partial<SettingsState & SettingsActions>) => void, settings: EmbeddingSettings): void {
  set({
    embeddingBaseUrl: settings.baseUrl,
    embeddingModel: settings.model,
    embeddingHasToken: settings.hasToken,
    embeddingDimensions: settings.dimensions ? String(settings.dimensions) : '',
  })
}

function applySettingsChangedPayload(
  set: (partial: Partial<SettingsState & SettingsActions>) => void,
  payload: SettingsChangedPayload,
): void {
  if (payload.provider) {
    applyProviderSettings(set, payload.provider)
  }
  if (payload.chatModel) {
    set({ model: payload.chatModel.model })
  }
  if (payload.embedding) {
    applyEmbeddingSettings(set, payload.embedding)
  }
}

export const useSettingsStore = create<SettingsState & SettingsActions>((set, get) => ({
  providerName: 'openai',
  baseUrl: '',
  tokenInput: '',
  model: '',
  hasToken: false,
  embeddingBaseUrl: '',
  embeddingModel: '',
  embeddingTokenInput: '',
  embeddingHasToken: false,
  embeddingDimensions: '',
  isLoading: false,
  isSaving: false,
  error: null,
  savedAt: null,

  load: async () => {
    if (!window.workbench) return

    if (!releaseSettingsChangedSubscription && window.workbench.onSettingsChanged) {
      releaseSettingsChangedSubscription = window.workbench.onSettingsChanged((payload) => {
        applySettingsChangedPayload(set, payload)
      })
    }

    set({ isLoading: true, error: null })
    try {
      const providerResult = await window.workbench.getProviderSettings()
      if (!providerResult.ok) {
        set({ isLoading: false, error: getErrorMessage(providerResult.error, '加载设置失败') })
        return
      }
      applyProviderSettings(set, providerResult.data.settings)

      const modelResult = await window.workbench.getChatModelSettings()
      if (modelResult.ok) {
        set({ model: modelResult.data.settings.model })
      }

      const embeddingResult = await window.workbench.getEmbeddingSettings()
      if (embeddingResult.ok) {
        applyEmbeddingSettings(set, embeddingResult.data.settings)
      }

      set({ tokenInput: '', embeddingTokenInput: '', isLoading: false, error: null })
    } catch (error) {
      set({ isLoading: false, error: error instanceof Error ? error.message : '加载设置失败' })
    }
  },

  setProviderName: (value) => set({ providerName: value, error: null }),
  setBaseUrl: (value) => set({ baseUrl: value, error: null }),
  setTokenInput: (value) => set({ tokenInput: value, error: null }),
  setModel: (value) => set({ model: value, error: null }),
  setEmbeddingBaseUrl: (value) => set({ embeddingBaseUrl: value, error: null }),
  setEmbeddingModel: (value) => set({ embeddingModel: value, error: null }),
  setEmbeddingTokenInput: (value) => set({ embeddingTokenInput: value, error: null }),
  setEmbeddingDimensions: (value) => set({ embeddingDimensions: value, error: null }),

  save: async () => {
    if (!window.workbench) return false

    const {
      providerName,
      baseUrl,
      tokenInput,
      model,
      embeddingBaseUrl,
      embeddingModel,
      embeddingTokenInput,
      embeddingDimensions,
    } = get()
    set({ isSaving: true, error: null })

    try {
      const providerResult = await window.workbench.saveProviderSettings({
        providerName,
        baseUrl,
        token: tokenInput,
      })
      if (!providerResult.ok) {
        set({ isSaving: false, error: getErrorMessage(providerResult.error, '保存设置失败') })
        return false
      }
      applyProviderSettings(set, providerResult.data.settings)

      if (model.trim()) {
        const modelResult = await window.workbench.saveChatModelSettings({ model: model.trim() })
        if (!modelResult.ok) {
          set({ isSaving: false, error: getErrorMessage(modelResult.error, '保存设置失败') })
          return false
        }
      }

      const dimensions = embeddingDimensions.trim()
        ? Number.parseInt(embeddingDimensions.trim(), 10)
        : undefined
      const embeddingResult = await window.workbench.saveEmbeddingSettings({
        baseUrl: embeddingBaseUrl,
        model: embeddingModel.trim(),
        token: embeddingTokenInput,
        dimensions: Number.isFinite(dimensions) ? dimensions : undefined,
      })
      if (!embeddingResult.ok) {
        set({ isSaving: false, error: getErrorMessage(embeddingResult.error, '保存设置失败') })
        return false
      }
      applyEmbeddingSettings(set, embeddingResult.data.settings)

      set({
        tokenInput: '',
        embeddingTokenInput: '',
        isSaving: false,
        error: null,
        savedAt: Date.now(),
      })
      return true
    } catch (error) {
      set({ isSaving: false, error: error instanceof Error ? error.message : '保存设置失败' })
      return false
    }
  },
}))

export const selectSettingsBaseUrl = (s: SettingsState & SettingsActions) => s.baseUrl
export const selectSettingsProviderName = (s: SettingsState & SettingsActions) => s.providerName
export const selectSettingsModel = (s: SettingsState & SettingsActions) => s.model
export const selectSettingsTokenInput = (s: SettingsState & SettingsActions) => s.tokenInput
export const selectSettingsHasToken = (s: SettingsState & SettingsActions) => s.hasToken
export const selectSettingsEmbeddingBaseUrl = (s: SettingsState & SettingsActions) => s.embeddingBaseUrl
export const selectSettingsEmbeddingModel = (s: SettingsState & SettingsActions) => s.embeddingModel
export const selectSettingsEmbeddingTokenInput = (s: SettingsState & SettingsActions) => s.embeddingTokenInput
export const selectSettingsEmbeddingHasToken = (s: SettingsState & SettingsActions) => s.embeddingHasToken
export const selectSettingsEmbeddingDimensions = (s: SettingsState & SettingsActions) => s.embeddingDimensions
export const selectSettingsIsLoading = (s: SettingsState & SettingsActions) => s.isLoading
export const selectSettingsIsSaving = (s: SettingsState & SettingsActions) => s.isSaving
export const selectSettingsError = (s: SettingsState & SettingsActions) => s.error
export const selectSettingsSavedAt = (s: SettingsState & SettingsActions) => s.savedAt
