import type { IpcMain } from 'electron'
import { IPC_CHANNELS } from '../channels'
import { fail, ok } from '../response'
import { BrowserWindow } from 'electron'
import {
  getPythonSandboxService,
  getRuntimeProvisionProgress,
  getRuntimeRegistry,
  provisionManagedRuntime,
  subscribeRuntimeProvisionProgressChanges,
  subscribeRuntimeStatusChanges,
} from '../../services/runtime'
import type { PythonSandboxClearInput, PythonSandboxMutationInput, RuntimeProvisionInput } from '@/shared/ipc'

interface RuntimeIdPayload {
  runtimeId: string
}

let pythonSandboxSubscribed = false

function subscribePythonSandboxIfReady(): void {
  if (pythonSandboxSubscribed) return
  try {
    getPythonSandboxService().subscribe((payload) => {
      for (const win of BrowserWindow.getAllWindows()) {
        win.webContents.send(IPC_CHANNELS.pythonSandboxChanged, payload)
      }
    })
    pythonSandboxSubscribed = true
  } catch {
    // Runtime services are initialized in the background during startup.
  }
}

export function registerRuntimeHandlers(ipcMain: IpcMain): void {
  subscribePythonSandboxIfReady()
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

  ipcMain.handle(IPC_CHANNELS.pythonSandboxGet, async () => {
    try {
      subscribePythonSandboxIfReady()
      return ok({ snapshot: await getPythonSandboxService().snapshot() })
    } catch (error) {
      return fail('PYTHON_SANDBOX_GET_FAILED', error instanceof Error ? error.message : 'Unknown error')
    }
  })

  ipcMain.handle(IPC_CHANNELS.pythonSandboxPreviewInstall, async (_event, payload?: { packages?: string[]; allowNetwork?: boolean }) => {
    if (!payload?.packages?.length) return fail('INVALID_PAYLOAD', 'packages are required.')
    try {
      subscribePythonSandboxIfReady()
      return ok({ preview: await getPythonSandboxService().previewInstall(payload.packages, payload.allowNetwork === true) })
    } catch (error) {
      return fail('PYTHON_SANDBOX_PREVIEW_FAILED', error instanceof Error ? error.message : 'Unknown error')
    }
  })

  ipcMain.handle(IPC_CHANNELS.pythonSandboxMutate, async (_event, payload?: PythonSandboxMutationInput) => {
    if (!payload?.kind) return fail('INVALID_PAYLOAD', 'mutation kind is required.')
    try {
      subscribePythonSandboxIfReady()
      return ok({ snapshot: await getPythonSandboxService().mutate(payload) })
    } catch (error) {
      return fail('PYTHON_SANDBOX_MUTATION_FAILED', error instanceof Error ? error.message : 'Unknown error')
    }
  })

  ipcMain.handle(IPC_CHANNELS.pythonSandboxClear, async (_event, payload?: PythonSandboxClearInput) => {
    if (!payload?.category) return fail('INVALID_PAYLOAD', 'storage category is required.')
    try {
      subscribePythonSandboxIfReady()
      return ok({ snapshot: await getPythonSandboxService().clear(payload) })
    } catch (error) {
      return fail('PYTHON_SANDBOX_CLEAR_FAILED', error instanceof Error ? error.message : 'Unknown error')
    }
  })

  ipcMain.handle(IPC_CHANNELS.pythonSandboxReset, async () => {
    try {
      subscribePythonSandboxIfReady()
      return ok({ snapshot: await getPythonSandboxService().reset() })
    } catch (error) {
      return fail('PYTHON_SANDBOX_RESET_FAILED', error instanceof Error ? error.message : 'Unknown error')
    }
  })
}
