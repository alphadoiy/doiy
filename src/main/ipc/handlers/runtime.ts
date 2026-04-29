import type { IpcMain } from 'electron'
import { IPC_CHANNELS } from '../channels'
import { fail, ok } from '../response'
import { getRuntimeRegistry, subscribeRuntimeStatusChanges } from '../../services/runtime'
import type { RuntimeProvisionInput } from '@/shared/ipc'

interface RuntimeIdPayload {
  runtimeId: string
}

export function registerRuntimeHandlers(ipcMain: IpcMain): void {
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
    if (!payload?.runtimeId || !payload.options?.strategy) {
      return fail('INVALID_PAYLOAD', 'runtimeId and options.strategy are required.')
    }

    try {
      const result = await getRuntimeRegistry().provision(payload.runtimeId, payload.options)
      return ok({ result })
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error'
      return fail('RUNTIME_PROVISION_FAILED', message)
    }
  })
}
