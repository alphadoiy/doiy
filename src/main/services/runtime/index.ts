import type { App, WebContents } from 'electron'
import { BrowserWindow } from 'electron'
import { IPC_CHANNELS } from '../../ipc/channels'
import { getLogger } from '../logging/LoggerService'
import { BundledPythonManager } from './BundledPythonManager'
import { HealthCheckScheduler } from './HealthCheckScheduler'
import { RuntimeRegistry } from './RuntimeRegistry'
import { NodeRuntimeProvider } from './providers/NodeRuntimeProvider'
import { PythonRuntimeProvider } from './providers/PythonRuntimeProvider'
import type { RuntimeStatusChangedPayload } from './types'

const logger = getLogger('runtime')

let registry: RuntimeRegistry | null = null
let scheduler: HealthCheckScheduler | null = null
const statusSubscribers = new Set<WebContents>()

function notifyRuntimeStatusChanged(payload: RuntimeStatusChangedPayload): void {
  if (statusSubscribers.size > 0) {
    for (const wc of statusSubscribers) {
      if (wc.isDestroyed()) {
        statusSubscribers.delete(wc)
        continue
      }
      wc.send(IPC_CHANNELS.runtimeStatusChanged, payload)
    }
    return
  }

  for (const win of BrowserWindow.getAllWindows()) {
    win.webContents.send(IPC_CHANNELS.runtimeStatusChanged, payload)
  }
}

export function subscribeRuntimeStatusChanges(sender: WebContents): () => void {
  statusSubscribers.add(sender)
  const cleanup = () => statusSubscribers.delete(sender)
  sender.once('destroyed', cleanup)
  return cleanup
}

async function publishRuntimeStatus(): Promise<void> {
  if (!registry) return
  const runtimes = await registry.getStatus()
  notifyRuntimeStatusChanged({ runtimes, updatedAt: Date.now() })
}

export function initRuntimeServices(app: App): void {
  if (registry) return

  const bundledPython = new BundledPythonManager(process.resourcesPath, app.getPath('userData'))

  const nextRegistry = new RuntimeRegistry()
  nextRegistry.register(new NodeRuntimeProvider())
  nextRegistry.register(new PythonRuntimeProvider({
    bundledManager: bundledPython,
    defaultVenvRoot: bundledPython.getDefaultVenvRoot(),
  }))

  registry = nextRegistry
  scheduler = new HealthCheckScheduler(nextRegistry, 30000)
  scheduler.start(async () => {
    await publishRuntimeStatus()
  })

  void publishRuntimeStatus()

  logger.info({ providerCount: registry.listProviders().length }, 'runtime services initialized')
}

export function getRuntimeRegistry(): RuntimeRegistry {
  if (!registry) throw new Error('Runtime services not initialized')
  return registry
}

export async function stopRuntimeServices(): Promise<void> {
  if (!registry) return
  if (scheduler) {
    scheduler.stop()
    scheduler = null
  }
  await registry.shutdown()
  registry = null
  statusSubscribers.clear()
}
