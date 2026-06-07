import type { App, WebContents } from 'electron'
import { BrowserWindow } from 'electron'
import path from 'node:path'
import { IPC_CHANNELS } from '../../ipc/channels'
import { getLogger } from '../logging/LoggerService'
import { HealthCheckScheduler } from './HealthCheckScheduler'
import { RuntimeRegistry } from './RuntimeRegistry'
import { NodeRuntimeProvider } from './providers/NodeRuntimeProvider'
import { PythonContainerRuntimeProvider } from './providers/PythonContainerRuntimeProvider'
import { SandboxContainerService } from './SandboxContainerService'
import { resolveScriptPath } from './paths'
import type {
  RuntimeProvisionProgressSnapshot,
  RuntimeProvisionResult,
  RuntimeStatusChangedPayload,
} from './types'

const logger = getLogger('runtime')

let registry: RuntimeRegistry | null = null
let scheduler: HealthCheckScheduler | null = null
let sandboxContainer: SandboxContainerService | null = null
const statusSubscribers = new Set<WebContents>()
const progressSubscribers = new Set<WebContents>()
const managedProvisioners = new Map<string, () => Promise<RuntimeProvisionResult>>()
const managedProvisionInFlight = new Map<string, Promise<RuntimeProvisionResult>>()
const runtimePhaseStartedAt = new Map<string, number>()
const runtimeStartedAt = new Map<string, number>()
let pythonContainerOperation: Promise<unknown> = Promise.resolve()
let runtimeProvisionProgress: RuntimeProvisionProgressSnapshot = {
  runtimeId: 'python',
  phase: 'idle',
  label: '运行容器待准备',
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

async function runPythonContainerOperation<T>(operation: () => Promise<T>): Promise<T> {
  const previous = pythonContainerOperation.catch(() => undefined)
  let release: () => void = () => {}
  pythonContainerOperation = previous.then(() => new Promise<void>((resolve) => {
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
    label: '运行容器后台准备中',
    detail: `${Math.round(delayMs / 1000)} 秒后开始`,
    progress: 4,
  })
  setTimeout(() => {
    void initRuntimeServices(app).catch((error) => {
      const message = error instanceof Error ? error.message : String(error)
      updateRuntimeProvisionProgress({
        runtimeId: 'python',
        phase: 'failed',
        label: '运行容器准备失败',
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
    label: '检查运行容器',
    detail: '准备容器运行参数',
    progress: 12,
    startedAt: Date.now(),
  })
  const isDev = !app.isPackaged
  const runtimeStateRoot = isDev
    ? path.join(app.getAppPath(), '.doiy', 'runtime')
    : path.join(app.getPath('userData'), 'runtime')
  const requirementsPath = resolveScriptPath('python', 'requirements.txt')
  const imageBuildContextPath = resolveScriptPath('python', 'container')
  updateRuntimeProvisionProgress({
    runtimeId: 'python',
    phase: 'container-create',
    label: '准备运行容器',
    detail: '检查 Docker 镜像与容器',
    progress: 24,
  })

  const nextRegistry = new RuntimeRegistry()
  nextRegistry.register(new NodeRuntimeProvider())

  registry = nextRegistry
  sandboxContainer = new SandboxContainerService(runtimeStateRoot, requirementsPath, imageBuildContextPath, runPythonContainerOperation)
  const pythonProvider = new PythonContainerRuntimeProvider(sandboxContainer)
  nextRegistry.register(pythonProvider)

  const provisionPython = async (): Promise<RuntimeProvisionResult> => {
    const result = await runPythonContainerOperation(() => nextRegistry.provision('python'))
    if (result.success) {
      logger.info({ runtimePath: result.runtimePath }, 'sandbox container runtime provisioned')
    } else {
      logger.warn({ error: result.error }, 'sandbox container runtime provision failed')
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

export function getSandboxContainerService(): SandboxContainerService {
  if (!sandboxContainer) throw new Error('Sandbox container service not initialized')
  return sandboxContainer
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
            label: '运行容器已就绪',
            detail: '容器依赖准备完成',
            progress: 100,
          }
        : {
            runtimeId,
            phase: 'failed',
            label: '运行容器准备失败',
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
  sandboxContainer = null
  managedProvisioners.clear()
  managedProvisionInFlight.clear()
  statusSubscribers.clear()
  progressSubscribers.clear()
}
