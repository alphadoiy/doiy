import type { App } from 'electron'
import type { Api, Model } from '@mariozechner/pi-ai'
import { resolveModelFromSettings } from '@/shared/model/resolveModel'
import {
  loadEmbeddingSettings,
  loadEmbeddingToken,
  loadProviderName,
  loadProviderSettings,
  loadProviderToken,
  loadChatModelSettings,
} from '../preferences/PreferenceService'

/**
 * Maps Doiy preference settings to a pi-ai Model object.
 *
 * For built-in providers (anthropic, google, openai, etc.), uses the pi-ai
 * registry. For custom/self-hosted endpoints (ollama, lm-studio, etc.),
 * constructs a custom Model with the OpenAI-compatible API.
 */

function resolveModel(app: App, modelIdOverride?: string): Model<Api> {
  const providerName = loadProviderName(app)
  const modelId = modelIdOverride?.trim() || loadChatModelSettings(app).model
  const settings = loadProviderSettings(app)
  return resolveModelFromSettings({
    providerName,
    modelId,
    baseUrl: settings.baseUrl,
  })
}

export function resolveModelConfig(app: App, modelIdOverride?: string): {
  model: Model<Api>
  apiKey: string | undefined
} {
  const token = loadProviderToken(app)
  return {
    model: resolveModel(app, modelIdOverride),
    apiKey: token ?? undefined,
  }
}

export function resolveEmbeddingConfig(app: App): {
  model: string
  baseUrl: string
  apiKey: string | undefined
  dimensions?: number
} {
  const settings = loadEmbeddingSettings(app)
  const token = loadEmbeddingToken(app)
  return {
    model: settings.model,
    baseUrl: settings.baseUrl,
    apiKey: token ?? undefined,
    dimensions: settings.dimensions,
  }
}
