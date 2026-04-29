import { getLogger } from '../logging/LoggerService'
import type { RuntimeRegistry } from './RuntimeRegistry'

const logger = getLogger('runtime.health-scheduler')

export class HealthCheckScheduler {
  private timer: NodeJS.Timeout | null = null

  constructor(
    private readonly registry: RuntimeRegistry,
    private readonly intervalMs = 30000,
  ) {}

  start(onTick?: () => Promise<void>): void {
    if (this.timer) return

    const run = async () => {
      try {
        const providers = this.registry.listProviders()
        await Promise.all(providers.map((provider) => this.registry.healthCheck(provider.id)))
        if (onTick) await onTick()
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        logger.warn({ message }, 'runtime health check tick failed')
      }
    }

    this.timer = setInterval(() => {
      void run()
    }, this.intervalMs)
    void run()
  }

  stop(): void {
    if (!this.timer) return
    clearInterval(this.timer)
    this.timer = null
  }
}
