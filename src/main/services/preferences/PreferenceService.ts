import fs from 'node:fs'
import path from 'node:path'
import { safeStorage } from 'electron'
import type { App } from 'electron'
import type {
  ChatModelSettings,
  EmbeddingSettings,
  ProviderSettings,
  UpdateChatModelSettingsInput,
  UpdateEmbeddingSettingsInput,
  UpdateProviderSettingsInput,
} from '@/shared/ipc'

const PREFS_FILE = 'preferences.json'

type PersistedPreferences = {
  window_pinned?: boolean
  provider_name?: string
  provider_base_url?: string
  provider_token_encrypted?: string
  chat_model?: string
  embedding_model?: string
  embedding_base_url?: string
  embedding_token_encrypted?: string
  embedding_dimensions?: number
  agent_additional_working_directories?: string[]
}

export type AppPreferences = {
  window_pinned: boolean
}

export type AgentWorkspaceSettings = {
  additionalWorkingDirectories: string[]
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

function normalizeAdditionalWorkingDirectories(input: unknown): string[] {
  if (!Array.isArray(input)) return []
  const normalized = input
    .filter((item): item is string => typeof item === 'string')
    .map((item) => item.trim())
    .filter((item) => item.length > 0)
  return Array.from(new Set(normalized))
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

function hasStoredEmbeddingToken(preferences: PersistedPreferences): boolean {
  return typeof preferences.embedding_token_encrypted === 'string' && preferences.embedding_token_encrypted.length > 0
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

export function loadEmbeddingToken(app: App): string | null {
  const prefs = readPersistedPreferences(app)
  const encrypted = prefs.embedding_token_encrypted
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

export function loadProviderName(app: App): string {
  const prefs = readPersistedPreferences(app)
  return typeof prefs.provider_name === 'string' && prefs.provider_name.trim().length > 0
    ? prefs.provider_name.trim()
    : 'openai'
}

export function loadProviderSettings(app: App): ProviderSettings {
  const prefs = readPersistedPreferences(app)
  return {
    providerName: typeof prefs.provider_name === 'string' && prefs.provider_name.trim().length > 0
      ? prefs.provider_name.trim()
      : 'openai',
    baseUrl: typeof prefs.provider_base_url === 'string' ? prefs.provider_base_url : '',
    hasToken: hasStoredToken(prefs),
  }
}

export function saveProviderSettings(app: App, input: UpdateProviderSettingsInput): ProviderSettings {
  const current = readPersistedPreferences(app)
  const normalizedBaseUrl = normalizeBaseUrl(input.baseUrl)
  const providerName = typeof input.providerName === 'string' && input.providerName.trim().length > 0
    ? input.providerName.trim()
    : current.provider_name ?? 'openai'
  const next: PersistedPreferences = {
    ...current,
    provider_name: providerName,
    provider_base_url: normalizedBaseUrl,
  }

  if (typeof input.token === 'string' && input.token.trim().length > 0) {
    next.provider_token_encrypted = encryptToken(input.token.trim())
  }

  writePersistedPreferences(app, next)

  return {
    providerName,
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

export function loadEmbeddingSettings(app: App): EmbeddingSettings {
  const prefs = readPersistedPreferences(app)
  return {
    model: typeof prefs.embedding_model === 'string' && prefs.embedding_model.trim().length > 0
      ? prefs.embedding_model.trim()
      : 'text-embedding-3-small',
    baseUrl: typeof prefs.embedding_base_url === 'string' ? prefs.embedding_base_url : '',
    hasToken: hasStoredEmbeddingToken(prefs),
    dimensions: typeof prefs.embedding_dimensions === 'number' && Number.isFinite(prefs.embedding_dimensions)
      ? prefs.embedding_dimensions
      : undefined,
  }
}

export function saveEmbeddingSettings(app: App, input: UpdateEmbeddingSettingsInput): EmbeddingSettings {
  if (!input || typeof input.model !== 'string' || input.model.trim().length === 0) {
    throw new Error('Embedding model is required.')
  }

  const current = readPersistedPreferences(app)
  const normalizedBaseUrl = normalizeBaseUrl(input.baseUrl)
  const dimensions = typeof input.dimensions === 'number' && Number.isFinite(input.dimensions) && input.dimensions > 0
    ? Math.floor(input.dimensions)
    : undefined

  const next: PersistedPreferences = {
    ...current,
    embedding_model: input.model.trim(),
    embedding_base_url: normalizedBaseUrl,
    embedding_dimensions: dimensions,
  }

  if (typeof input.token === 'string' && input.token.trim().length > 0) {
    next.embedding_token_encrypted = encryptToken(input.token.trim())
  }

  writePersistedPreferences(app, next)

  return {
    model: input.model.trim(),
    baseUrl: normalizedBaseUrl,
    hasToken: hasStoredEmbeddingToken(next),
    dimensions,
  }
}

export function loadAgentWorkspaceSettings(app: App): AgentWorkspaceSettings {
  const prefs = readPersistedPreferences(app)
  return {
    additionalWorkingDirectories: normalizeAdditionalWorkingDirectories(
      prefs.agent_additional_working_directories,
    ),
  }
}

export function saveAgentWorkspaceSettings(app: App, settings: AgentWorkspaceSettings): AgentWorkspaceSettings {
  const current = readPersistedPreferences(app)
  const additionalWorkingDirectories = normalizeAdditionalWorkingDirectories(
    settings.additionalWorkingDirectories,
  )
  const next: PersistedPreferences = {
    ...current,
    agent_additional_working_directories: additionalWorkingDirectories,
  }
  writePersistedPreferences(app, next)
  return { additionalWorkingDirectories }
}
