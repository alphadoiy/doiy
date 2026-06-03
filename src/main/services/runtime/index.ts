import type { App, WebContents } from 'electron'
import { BrowserWindow } from 'electron'
import path from 'node:path'
import { IPC_CHANNELS } from '../../ipc/channels'
import { getLogger } from '../logging/LoggerService'
import { BundledPythonManager } from './BundledPythonManager'
import { HealthCheckScheduler } from './HealthCheckScheduler'
import { RuntimeRegistry } from './RuntimeRegistry'
import { NodeRuntimeProvider } from './providers/NodeRuntimeProvider'
import { PythonRuntimeProvider } from './providers/PythonRuntimeProvider'
import { PythonSandboxService } from './PythonSandboxService'
import { resolveScriptPath } from './paths'
import { registerRuntimeSandboxReadRoot } from './sandbox'
import type { RuntimeProvisionResult, RuntimeStatusChangedPayload } from './types'

const logger = getLogger('runtime')

let registry: RuntimeRegistry | null = null
let scheduler: HealthCheckScheduler | null = null
let pythonSandbox: PythonSandboxService | null = null
const statusSubscribers = new Set<WebContents>()
const managedProvisioners = new Map<string, () => Promise<RuntimeProvisionResult>>()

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

export async function initRuntimeServices(app: App): Promise<void> {
  if (registry) return

  const isDev = !app.isPackaged
  const runtimeResourcesRoot = isDev
    ? path.join(app.getAppPath(), 'vendor')
    : process.resourcesPath
  const runtimeStateRoot = isDev
    ? path.join(app.getAppPath(), '.doiy', 'runtime')
    : path.join(app.getPath('userData'), 'runtime')
  registerRuntimeSandboxReadRoot(runtimeResourcesRoot)
  registerRuntimeSandboxReadRoot(runtimeStateRoot)
  const bundledPython = new BundledPythonManager(runtimeResourcesRoot, app.getPath('userData'))
  const defaultVenvRoot = isDev
    ? path.join(runtimeStateRoot, 'venvs')
    : bundledPython.getDefaultVenvRoot()
  const requirementsPath = resolveScriptPath('python', 'requirements.txt')
  const runtimeManifestPath = resolveScriptPath('python', 'runtime-manifest.json')
  const hasWheelhouse = await bundledPython.hasWheelhouse()
  if (!isDev && !hasWheelhouse) {
    logger.warn({ wheelhousePath: bundledPython.getWheelhousePath() }, 'bundled python wheelhouse missing')
  }
  const installPackages = hasWheelhouse
    ? ['--no-index', '--find-links', bundledPython.getWheelhousePath(), '--only-binary', ':all:', '-r', requirementsPath]
    : ['-r', requirementsPath]
  const provisionFingerprint = hasWheelhouse
    ? await bundledPython.getRuntimeFingerprint(runtimeManifestPath)
    : undefined

  const nextRegistry = new RuntimeRegistry()
  nextRegistry.register(new NodeRuntimeProvider())
  const pythonProvider = new PythonRuntimeProvider({
    bundledManager: bundledPython,
    defaultVenvRoot,
    allowBundledRuntimeFallback: false,
    allowCustomRuntimeFallback: isDev,
    allowSystemRuntimeFallback: false,
    allowSystemBootstrap: isDev,
    healthCheckScript: 'import trafilatura; print("ok")',
    runtimeStateRoot,
    provisionFingerprint,
  })
  nextRegistry.register(pythonProvider)

  registry = nextRegistry
  pythonSandbox = new PythonSandboxService(runtimeStateRoot, runtimeResourcesRoot, bundledPython, requirementsPath)

  const provisionPython = async (): Promise<RuntimeProvisionResult> => {
    const result = !isDev && !hasWheelhouse
      ? { success: false, error: `Bundled Python wheelhouse not found: ${bundledPython.getWheelhousePath()}` }
      : await nextRegistry.provision('python', {
        packages: installPackages,
      })
    if (result.success) {
      logger.info({ runtimePath: result.runtimePath }, 'python runtime provisioned')
    } else {
      pythonProvider.disableRuntime(result.error || 'Python runtime provision failed')
      logger.warn({ error: result.error }, 'python runtime provision failed')
    }
    return result
  }
  managedProvisioners.set('python', provisionPython)
  managedProvisioners.set('node', () => nextRegistry.provision('node'))

  await provisionPython()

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

export function getPythonSandboxService(): PythonSandboxService {
  if (!pythonSandbox) throw new Error('Python sandbox service not initialized')
  return pythonSandbox
}

export async function provisionManagedRuntime(runtimeId: string): Promise<RuntimeProvisionResult> {
  const provision = managedProvisioners.get(runtimeId)
  if (!provision) throw new Error(`RUNTIME_NOT_FOUND: ${runtimeId}`)
  const result = await provision()
  await publishRuntimeStatus()
  return result
}

export async function stopRuntimeServices(): Promise<void> {
  if (!registry) return
  if (scheduler) {
    scheduler.stop()
    scheduler = null
  }
  await registry.shutdown()
  registry = null
  pythonSandbox = null
  managedProvisioners.clear()
  statusSubscribers.clear()
}
