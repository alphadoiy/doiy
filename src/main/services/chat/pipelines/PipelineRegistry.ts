import type { ChatPipeline } from './types'

const registry = new Map<string, ChatPipeline>()

export function registerPipeline(mode: string, pipeline: ChatPipeline): void {
  registry.set(mode, pipeline)
}

export function resolvePipeline(mode: string): ChatPipeline {
  return registry.get(mode) ?? registry.get('default')!
}
