import type { SimpleStreamOptions } from '@earendil-works/pi-ai'

type ReasoningModel = { reasoning?: boolean }

export function resolveThinkingLevel(
  model: ReasoningModel,
  thinkingEnabled?: boolean,
): 'low' | undefined {
  if (!thinkingEnabled || !model.reasoning) return undefined
  return 'low'
}

export function createReasoningStreamOptions(
  model: ReasoningModel,
  thinkingEnabled?: boolean,
): Omit<SimpleStreamOptions, 'apiKey' | 'signal'> | undefined {
  const reasoning = resolveThinkingLevel(model, thinkingEnabled)
  return reasoning ? { reasoning } : undefined
}
