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
import type {
  RuntimeProvisionProgressSnapshot,
  RuntimeProvisionResult,
  RuntimeStatusChangedPayload,
} from './types'

const logger = getLogger('runtime')

let registry: RuntimeRegistry | null = null
let scheduler: HealthCheckScheduler | null = null
let pythonSandbox: PythonSandboxService | null = null
const statusSubscribers = new Set<WebContents>()
const progressSubscribers = new Set<WebContents>()
const managedProvisioners = new Map<string, () => Promise<RuntimeProvisionResult>>()
const managedProvisionInFlight = new Map<string, Promise<RuntimeProvisionResult>>()
const runtimePhaseStartedAt = new Map<string, number>()
const runtimeStartedAt = new Map<string, number>()
let pythonVenvOperation: Promise<unknown> = Promise.resolve()
let runtimeProvisionProgress: RuntimeProvisionProgressSnapshot = {
  runtimeId: 'python',
  phase: 'idle',
  label: 'Python 环境待准备',
  progress: 0,
  updatedAt: Date.now(),
}

function notifyRuntimeProvisionProgressChanged(progress: RuntimeProvisionProgressSnapshot): void {
  const payload = { progress }
  if (progressSubscribers.size > 0) {
    for (const wc of progressSubscribers) {
      if (wc.isDestroyed()) {
        progressSubscribers.delete(wc)
        continue
      }
      wc.send(IPC_CHANNELS.runtimeProvisionProgressChanged, payload)
    }
    return
  }

  for (const win of BrowserWindow.getAllWindows()) {
    win.webContents.send(IPC_CHANNELS.runtimeProvisionProgressChanged, payload)
  }
}

function updateRuntimeProvisionProgress(input: Partial<RuntimeProvisionProgressSnapshot>): RuntimeProvisionProgressSnapshot {
  const runtimeId = input.runtimeId ?? runtimeProvisionProgress.runtimeId
  const now = Date.now()
  const previous = runtimeProvisionProgress
  const phase = input.phase ?? previous.phase
  const phaseChanged = phase !== previous.phase

  if (!runtimeStartedAt.has(runtimeId) && phase !== 'idle' && phase !== 'scheduled') {
    runtimeStartedAt.set(runtimeId, now)
  }
  if (phaseChanged) {
    const previousStartedAt = runtimePhaseStartedAt.get(runtimeId)
    if (previousStartedAt && previous.phase !== 'idle' && previous.phase !== 'scheduled') {
      logger.info({
        runtimeId,
        phase: previous.phase,
        elapsedMs: now - previousStartedAt,
      }, 'runtime provision phase completed')
    }
    runtimePhaseStartedAt.set(runtimeId, now)
  }

  const startedAt = input.startedAt ?? previous.startedAt ?? runtimeStartedAt.get(runtimeId)
  const finishedAt = input.finishedAt ?? (phase === 'complete' || phase === 'failed' ? now : undefined)
  const next: RuntimeProvisionProgressSnapshot = {
    runtimeId,
    phase,
    label: input.label ?? previous.label,
    detail: input.detail ?? previous.detail,
    progress: Math.max(0, Math.min(100, input.progress ?? previous.progress)),
    startedAt,
    updatedAt: now,
    finishedAt,
    elapsedMs: startedAt ? now - startedAt : previous.elapsedMs,
    phaseElapsedMs: runtimePhaseStartedAt.get(runtimeId) ? now - (runtimePhaseStartedAt.get(runtimeId) ?? now) : undefined,
    error: input.error,
  }
  runtimeProvisionProgress = next
  notifyRuntimeProvisionProgressChanged(next)
  return next
}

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

export function subscribeRuntimeProvisionProgressChanges(sender: WebContents): () => void {
  if (progressSubscribers.has(sender)) {
    return () => progressSubscribers.delete(sender)
  }
  progressSubscribers.add(sender)
  const cleanup = () => progressSubscribers.delete(sender)
  sender.once('destroyed', cleanup)
  return cleanup
}

async function runPythonVenvOperation<T>(operation: () => Promise<T>): Promise<T> {
  const previous = pythonVenvOperation.catch(() => undefined)
  let release: () => void = () => {}
  pythonVenvOperation = previous.then(() => new Promise<void>((resolve) => {
    release = resolve
  }))
  await previous
  try {
    return await operation()
  } finally {
    release()
  }
}

export function getRuntimeProvisionProgress(): RuntimeProvisionProgressSnapshot {
  return runtimeProvisionProgress
}

export function scheduleRuntimeServicesStartup(app: App, delayMs = 2500): void {
  updateRuntimeProvisionProgress({
    runtimeId: 'python',
    phase: 'scheduled',
    label: 'Python 环境后台准备中',
    detail: `${Math.round(delayMs / 1000)} 秒后开始`,
    progress: 4,
  })
  setTimeout(() => {
    void initRuntimeServices(app).catch((error) => {
      const message = error instanceof Error ? error.message : String(error)
      updateRuntimeProvisionProgress({
        runtimeId: 'python',
        phase: 'failed',
        label: 'Python 环境准备失败',
        detail: message,
        progress: 100,
        error: message,
      })
      logger.error({ error }, 'runtime services initialization failed')
    })
  }, delayMs)
}

async function publishRuntimeStatus(): Promise<void> {
  if (!registry) return
  const runtimes = await registry.getStatus()
  notifyRuntimeStatusChanged({ runtimes, updatedAt: Date.now() })
}

export async function initRuntimeServices(app: App): Promise<void> {
  if (registry) return

  updateRuntimeProvisionProgress({
    runtimeId: 'python',
    phase: 'fingerprint',
    label: '检查 Python 资源',
    detail: '读取 wheelhouse 指纹',
    progress: 12,
    startedAt: Date.now(),
  })
  const isDev = !app.isPackaged
  const runtimeResourcesRoot = isDev
    ? path.join(app.getAppPath(), 'vendor')
    : process.resourcesPath
  const runtimeStateRoot = isDev
    ? path.join(app.getAppPath(), '.doiy', 'runtime')
    : path.join(app.getPath('userData'), 'runtime')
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
  updateRuntimeProvisionProgress({
    runtimeId: 'python',
    phase: 'venv-create',
    label: '准备 Python 环境',
    detail: '检查默认虚拟环境',
    progress: 24,
  })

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
  pythonSandbox = new PythonSandboxService(runtimeStateRoot, runtimeResourcesRoot, bundledPython, requirementsPath, runPythonVenvOperation)

  const provisionPython = async (): Promise<RuntimeProvisionResult> => {
    const result = !isDev && !hasWheelhouse
      ? { success: false, error: `Bundled Python wheelhouse not found: ${bundledPython.getWheelhousePath()}` }
      : await runPythonVenvOperation(() => nextRegistry.provision('python', {
          packages: installPackages,
          onProgress: (progress) => updateRuntimeProvisionProgress({ runtimeId: 'python', ...progress }),
        }))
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

  await provisionManagedRuntime('python')
  scheduler = new HealthCheckScheduler(nextRegistry, 30000)
  scheduler.start(async () => {
    await publishRuntimeStatus()
  })

  await publishRuntimeStatus()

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
  const inFlight = managedProvisionInFlight.get(runtimeId)
  if (inFlight) return inFlight
  const provision = managedProvisioners.get(runtimeId)
  if (!provision) throw new Error(`RUNTIME_NOT_FOUND: ${runtimeId}`)
  const task = (async () => {
    const result = await provision()
    await publishRuntimeStatus()
    if (runtimeId === 'python') {
      updateRuntimeProvisionProgress(result.success
        ? {
            runtimeId,
            phase: 'complete',
            label: 'Python 环境已就绪',
            detail: '基础依赖准备完成',
            progress: 100,
          }
        : {
            runtimeId,
            phase: 'failed',
            label: 'Python 环境准备失败',
            detail: result.error,
            progress: 100,
            error: result.error,
          })
    }
    return result
  })()
  managedProvisionInFlight.set(runtimeId, task)
  try {
    return await task
  } finally {
    managedProvisionInFlight.delete(runtimeId)
  }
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
  managedProvisionInFlight.clear()
  statusSubscribers.clear()
  progressSubscribers.clear()
}
