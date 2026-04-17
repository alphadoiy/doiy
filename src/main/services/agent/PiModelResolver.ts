import type { App } from 'electron'
import type { Model } from '@mariozechner/pi-ai'
import { getModel, getProviders } from '@mariozechner/pi-ai'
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

const CUSTOM_ENDPOINT_PROVIDERS = new Set([
  'ollama',
  'lm-studio',
  'custom',
])

function resolveModel(app: App, modelIdOverride?: string): Model<any> {
  const providerName = loadProviderName(app)
  const modelId = modelIdOverride?.trim() || loadChatModelSettings(app).model
  if (!modelId) {
    throw new Error('聊天模型未配置，请先到设置页填写模型 ID。')
  }
  const settings = loadProviderSettings(app)

  // For known built-in providers, try the pi-ai registry first
  const knownProviders = getProviders()
  if (knownProviders.includes(providerName as any) && !CUSTOM_ENDPOINT_PROVIDERS.has(providerName)) {
    try {
      const builtInModel = getModel(providerName as any, modelId as any)
      if (builtInModel) {
        return builtInModel
      }
    } catch {
      // Model not found in registry — fall through to custom model construction
    }
  }

  // Construct a custom OpenAI-compatible model for custom endpoints or unknown models
  const baseUrl = settings.baseUrl || 'http://localhost:11434/v1'
  const model: Model<'openai-completions'> = {
    id: modelId,
    name: `${modelId} (${providerName})`,
    api: 'openai-completions',
    provider: providerName,
    reasoning: false,
    input: ['text'],
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    contextWindow: 128000,
    maxTokens: 32000,
    baseUrl,
    compat: {
      supportsDeveloperRole: false,
      supportsReasoningEffort: false,
    },
  }

  return model
}

export function resolveModelConfig(app: App, modelIdOverride?: string): {
  model: Model<any>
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
