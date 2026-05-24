import type { Api, KnownProvider, Model } from '@mariozechner/pi-ai'
import { getModels, getProviders } from '@mariozechner/pi-ai'

const CUSTOM_ENDPOINT_PROVIDERS = new Set([
  'ollama',
  'lm-studio',
  'custom',
  'anthropic-compatible',
])

export interface ResolveModelInput {
  providerName: string
  modelId: string
  baseUrl?: string
}

function isKnownProvider(providerName: string): providerName is KnownProvider {
  return (getProviders() as string[]).includes(providerName)
}

/**
 * Resolve a pi-ai model from normalized provider/model/baseUrl settings.
 * Tries built-in registry first, then falls back to OpenAI-compatible custom model.
 */
export function resolveModelFromSettings(input: ResolveModelInput): Model<Api> {
  const providerName = input.providerName.trim()
  const modelId = input.modelId.trim()
  const baseUrl = input.baseUrl?.trim() || 'http://localhost:11434/v1'

  if (!modelId) {
    throw new Error('聊天模型未配置，请先到设置页填写模型 ID。')
  }

  if (providerName === 'anthropic-compatible') {
    return {
      id: modelId,
      name: `${modelId} (${providerName})`,
      api: 'anthropic-messages',
      provider: providerName,
      reasoning: false,
      input: ['text'],
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
      contextWindow: 128000,
      maxTokens: 32000,
      baseUrl,
    } satisfies Model<'anthropic-messages'>
  }

  if (isKnownProvider(providerName) && !CUSTOM_ENDPOINT_PROVIDERS.has(providerName)) {
    try {
      const builtInModel = getModels(providerName).find((model) => model.id === modelId)
      if (builtInModel) {
        return builtInModel
      }
    } catch {
      // Model not found in registry — fall through to custom model construction.
    }
  }

  return {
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
  } satisfies Model<'openai-completions'>
}
