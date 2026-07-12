import type { IpcMain } from 'electron'
import { IPC_CHANNELS } from '../channels'
import { fail, ok } from '../response'
import { BrowserWindow } from 'electron'
import {
  getSandboxContainerService,
  getRuntimeProvisionProgress,
  getRuntimeRegistry,
  provisionManagedRuntime,
  subscribeRuntimeProvisionProgressChanges,
  subscribeRuntimeStatusChanges,
} from '../../services/runtime'
import type { SandboxContainerClearInput, SandboxContainerMutationInput, RuntimeProvisionInput } from '@/shared/ipc'

interface RuntimeIdPayload {
  runtimeId: string
}

let sandboxContainerSubscribed = false

function subscribeSandboxContainerIfReady(): void {
  if (sandboxContainerSubscribed) return
  try {
    getSandboxContainerService().subscribe((payload) => {
      for (const win of BrowserWindow.getAllWindows()) {
        win.webContents.send(IPC_CHANNELS.sandboxContainerChanged, payload)
      }
    })
    sandboxContainerSubscribed = true
  } catch {
    // Runtime services are initialized in the background during startup.
  }
}

export function registerRuntimeHandlers(ipcMain: IpcMain): void {
  subscribeSandboxContainerIfReady()
  ipcMain.handle(IPC_CHANNELS.runtimeGetStatus, async (_event) => {
    try {
      subscribeRuntimeStatusChanges(_event.sender)
      const runtimes = await getRuntimeRegistry().getStatus()
      return ok({ runtimes })
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error'
      return fail('RUNTIME_GET_STATUS_FAILED', message)
    }
  })

  ipcMain.handle(IPC_CHANNELS.runtimeDetect, async (_event, payload?: RuntimeIdPayload) => {
    if (!payload?.runtimeId) {
      return fail('INVALID_PAYLOAD', 'runtimeId is required.')
    }

    try {
      const runtime = await getRuntimeRegistry().detect(payload.runtimeId)
      return ok({ runtime })
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error'
      return fail('RUNTIME_DETECT_FAILED', message)
    }
  })

  ipcMain.handle(IPC_CHANNELS.runtimeHealthCheck, async (_event, payload?: RuntimeIdPayload) => {
    if (!payload?.runtimeId) {
      return fail('INVALID_PAYLOAD', 'runtimeId is required.')
    }

    try {
      const health = await getRuntimeRegistry().healthCheck(payload.runtimeId)
      return ok({ health })
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error'
      return fail('RUNTIME_HEALTH_CHECK_FAILED', message)
    }
  })

  ipcMain.handle(IPC_CHANNELS.runtimeProvision, async (_event, payload?: RuntimeProvisionInput) => {
    if (!payload?.runtimeId) {
      return fail('INVALID_PAYLOAD', 'runtimeId is required.')
    }

    try {
      const result = await provisionManagedRuntime(payload.runtimeId)
      return ok({ result })
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error'
      return fail('RUNTIME_PROVISION_FAILED', message)
    }
  })

  ipcMain.handle(IPC_CHANNELS.runtimeProvisionProgressGet, async (_event) => {
    try {
      subscribeRuntimeProvisionProgressChanges(_event.sender)
      return ok({ progress: getRuntimeProvisionProgress() })
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error'
      return fail('RUNTIME_PROVISION_PROGRESS_FAILED', message)
    }
  })

  ipcMain.handle(IPC_CHANNELS.sandboxContainerGet, async () => {
    try {
      subscribeSandboxContainerIfReady()
      return ok({ snapshot: await getSandboxContainerService().snapshot() })
    } catch (error) {
      return fail('SANDBOX_CONTAINER_GET_FAILED', error instanceof Error ? error.message : 'Unknown error')
    }
  })

  ipcMain.handle(IPC_CHANNELS.sandboxContainerPreviewInstall, async (_event, payload?: { packages?: string[]; allowNetwork?: boolean }) => {
    if (!payload?.packages?.length) return fail('INVALID_PAYLOAD', 'packages are required.')
    try {
      subscribeSandboxContainerIfReady()
      return ok({ preview: await getSandboxContainerService().previewInstall(payload.packages, payload.allowNetwork === true) })
    } catch (error) {
      return fail('SANDBOX_CONTAINER_PREVIEW_FAILED', error instanceof Error ? error.message : 'Unknown error')
    }
  })

  ipcMain.handle(IPC_CHANNELS.sandboxContainerMutate, async (_event, payload?: SandboxContainerMutationInput) => {
    if (!payload?.kind) return fail('INVALID_PAYLOAD', 'mutation kind is required.')
    try {
      subscribeSandboxContainerIfReady()
      return ok({ snapshot: await getSandboxContainerService().mutate(payload) })
    } catch (error) {
      return fail('SANDBOX_CONTAINER_MUTATION_FAILED', error instanceof Error ? error.message : 'Unknown error')
    }
  })

  ipcMain.handle(IPC_CHANNELS.sandboxContainerClear, async (_event, payload?: SandboxContainerClearInput) => {
    if (!payload?.category) return fail('INVALID_PAYLOAD', 'storage category is required.')
    try {
      subscribeSandboxContainerIfReady()
      return ok({ snapshot: await getSandboxContainerService().clear(payload) })
    } catch (error) {
      return fail('SANDBOX_CONTAINER_CLEAR_FAILED', error instanceof Error ? error.message : 'Unknown error')
    }
  })

  ipcMain.handle(IPC_CHANNELS.sandboxContainerReset, async () => {
    try {
      subscribeSandboxContainerIfReady()
      return ok({ snapshot: await getSandboxContainerService().reset() })
    } catch (error) {
      return fail('SANDBOX_CONTAINER_RESET_FAILED', error instanceof Error ? error.message : 'Unknown error')
    }
  })
}
