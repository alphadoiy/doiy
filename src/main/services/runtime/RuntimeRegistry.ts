import { getLogger } from '../logging/LoggerService'
import type {
  RuntimeHealthCheckResult,
  RuntimeProvisionOptions,
  RuntimeProvisionResult,
  RuntimeCapability,
  RuntimeExecRequest,
  RuntimeExecResult,
  RuntimeProvider,
  RuntimeStatusSnapshot,
} from './types'

const logger = getLogger('runtime.registry')

export class RuntimeRegistry {
  private readonly providers = new Map<string, RuntimeProvider>()
  private readonly healthCache = new Map<string, RuntimeHealthCheckResult>()

  register(provider: RuntimeProvider): void {
    this.providers.set(provider.id, provider)
  }

  unregister(id: string): void {
    this.providers.delete(id)
    this.healthCache.delete(id)
  }

  listProviders(): RuntimeProvider[] {
    return Array.from(this.providers.values())
  }

  resolveByCapability(capability: RuntimeCapability): RuntimeProvider | null {
    for (const provider of this.providers.values()) {
      if (provider.capabilities.includes(capability)) return provider
    }
    return null
  }

  async ensureCapability(capability: RuntimeCapability): Promise<RuntimeProvider> {
    const provider = this.resolveByCapability(capability)
    if (!provider) {
      throw new Error(`RUNTIME_CAPABILITY_NOT_FOUND: ${capability}`)
    }

    const detect = await provider.detect()
    if (!detect.available) {
      throw new Error(detect.error || `Runtime ${provider.id} is not available.`)
    }

    return provider
  }

  async getStatus(): Promise<RuntimeStatusSnapshot[]> {
    const snapshots: RuntimeStatusSnapshot[] = []
    for (const provider of this.providers.values()) {
      const detect = await provider.detect()
      snapshots.push({
        id: provider.id,
        displayName: provider.displayName,
        capabilities: [...provider.capabilities],
        detect,
        health: this.healthCache.get(provider.id),
      })
    }
    return snapshots
  }

  async detect(id: string): Promise<RuntimeStatusSnapshot> {
    const provider = this.providers.get(id)
    if (!provider) throw new Error(`RUNTIME_NOT_FOUND: ${id}`)

    return {
      id: provider.id,
      displayName: provider.displayName,
      capabilities: [...provider.capabilities],
      detect: await provider.detect(),
      health: this.healthCache.get(provider.id),
    }
  }

  async healthCheck(id: string): Promise<RuntimeHealthCheckResult> {
    const provider = this.providers.get(id)
    if (!provider) throw new Error(`RUNTIME_NOT_FOUND: ${id}`)

    const health = await provider.healthCheck()
    this.healthCache.set(id, health)
    return health
  }

  async provision(id: string, options?: RuntimeProvisionOptions): Promise<RuntimeProvisionResult> {
    const provider = this.providers.get(id)
    if (!provider) throw new Error(`RUNTIME_NOT_FOUND: ${id}`)
    return provider.provision(options)
  }

  async execute(capability: RuntimeCapability, request: RuntimeExecRequest): Promise<RuntimeExecResult> {
    const provider = await this.ensureCapability(capability)
    return provider.execute(request)
  }

  async shutdown(): Promise<void> {
    const providers = this.listProviders()
    await Promise.all(providers.map(async (provider) => {
      try {
        await provider.teardown()
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        logger.warn({ runtimeId: provider.id, message }, 'runtime teardown failed')
      }
    }))
    this.healthCache.clear()
  }
}
