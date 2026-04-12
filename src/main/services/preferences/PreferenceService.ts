import fs from 'node:fs'
import path from 'node:path'
import { safeStorage } from 'electron'
import type { App } from 'electron'
import type { ChatModelSettings, ProviderSettings, UpdateChatModelSettingsInput, UpdateProviderSettingsInput } from '@/shared/ipc'

const PREFS_FILE = 'preferences.json'

type PersistedPreferences = {
  window_pinned?: boolean
  provider_base_url?: string
  provider_token_encrypted?: string
  chat_model?: string
}

export type AppPreferences = {
  window_pinned: boolean
}

function getPrefsPath(app: App): string {
  return path.join(app.getPath('userData'), PREFS_FILE)
}

function readPersistedPreferences(app: App): PersistedPreferences {
  try {
    const raw = fs.readFileSync(getPrefsPath(app), 'utf8')
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object') {
      return {}
    }
    return parsed as PersistedPreferences
  } catch {
    return {}
  }
}

function writePersistedPreferences(app: App, next: PersistedPreferences): void {
  fs.mkdirSync(app.getPath('userData'), { recursive: true })
  fs.writeFileSync(getPrefsPath(app), JSON.stringify(next, null, 2), 'utf8')
}

function normalizeBaseUrl(baseUrl: string): string {
  const trimmed = baseUrl.trim()

  try {
    const url = new URL(trimmed)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      throw new Error('Base URL must use http or https.')
    }
    return url.toString().replace(/\/+$/, '')
  } catch {
    throw new Error('Base URL must use http or https.')
  }
}

function encryptToken(token: string): string {
  if (!safeStorage.isEncryptionAvailable()) {
    throw new Error('System secure storage is not available.')
  }
  return safeStorage.encryptString(token).toString('base64')
}

function hasStoredToken(preferences: PersistedPreferences): boolean {
  return typeof preferences.provider_token_encrypted === 'string' && preferences.provider_token_encrypted.length > 0
}

export function loadProviderToken(app: App): string | null {
  const prefs = readPersistedPreferences(app)
  const encrypted = prefs.provider_token_encrypted
  if (typeof encrypted !== 'string' || encrypted.length === 0) {
    return null
  }

  if (!safeStorage.isEncryptionAvailable()) {
    throw new Error('System secure storage is not available.')
  }

  try {
    return safeStorage.decryptString(Buffer.from(encrypted, 'base64'))
  } catch {
    return null
  }
}

export function loadPrefs(app: App): AppPreferences {
  const prefs = readPersistedPreferences(app)
  return { window_pinned: Boolean(prefs.window_pinned) }
}

export function savePrefs(app: App, next: AppPreferences): void {
  const current = readPersistedPreferences(app)
  writePersistedPreferences(app, {
    ...current,
    window_pinned: next.window_pinned,
  })
}

export function loadProviderSettings(app: App): ProviderSettings {
  const prefs = readPersistedPreferences(app)
  return {
    baseUrl: typeof prefs.provider_base_url === 'string' ? prefs.provider_base_url : '',
    hasToken: hasStoredToken(prefs),
  }
}

export function saveProviderSettings(app: App, input: UpdateProviderSettingsInput): ProviderSettings {
  const current = readPersistedPreferences(app)
  const normalizedBaseUrl = normalizeBaseUrl(input.baseUrl)
  const next: PersistedPreferences = {
    ...current,
    provider_base_url: normalizedBaseUrl,
  }

  if (typeof input.token === 'string' && input.token.trim().length > 0) {
    next.provider_token_encrypted = encryptToken(input.token.trim())
  }

  writePersistedPreferences(app, next)

  return {
    baseUrl: normalizedBaseUrl,
    hasToken: hasStoredToken(next),
  }
}

export function loadChatModelSettings(app: App): ChatModelSettings {
  const prefs = readPersistedPreferences(app)
  return {
    model: typeof prefs.chat_model === 'string' && prefs.chat_model.trim().length > 0
      ? prefs.chat_model.trim()
      : 'gpt-4o-mini',
  }
}

export function saveChatModelSettings(app: App, input: UpdateChatModelSettingsInput): ChatModelSettings {
  if (!input || typeof input.model !== 'string' || input.model.trim().length === 0) {
    throw new Error('Model is required.')
  }

  const model = input.model.trim()
  const current = readPersistedPreferences(app)
  const next: PersistedPreferences = {
    ...current,
    chat_model: model,
  }

  writePersistedPreferences(app, next)

  return { model }
}
