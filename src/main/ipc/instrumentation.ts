import { randomUUID } from 'node:crypto'
import type { IpcMain, IpcMainInvokeEvent } from 'electron'
import { getLogger, sanitizeLogValue } from '../services/logging/LoggerService'

const logger = getLogger('ipc')
const SLOW_IPC_THRESHOLD_MS = 750

type IpcHandler = (event: IpcMainInvokeEvent, ...args: unknown[]) => unknown

function summarizeResult(result: unknown): { ok?: boolean; errorCode?: string; errorMessage?: string } {
  if (!result || typeof result !== 'object') return {}
  const record = result as Record<string, unknown>
  if (typeof record.ok !== 'boolean') return {}
  const error = record.error && typeof record.error === 'object' ? record.error as Record<string, unknown> : null
  return {
    ok: record.ok,
    errorCode: typeof error?.code === 'string' ? error.code : undefined,
    errorMessage: typeof error?.message === 'string' ? error.message : undefined,
  }
}

export function instrumentIpcMain(ipcMain: IpcMain): void {
  const originalHandle = ipcMain.handle.bind(ipcMain)
  ipcMain.handle = ((channel: string, listener: IpcHandler) => {
    return originalHandle(channel, async (event, ...args) => {
      const ipcRequestId = randomUUID()
      const startedAt = Date.now()
      logger.debug({
        event: 'ipc.invoke.start',
        ipcRequestId,
        channel,
        senderId: event.sender.id,
        args: sanitizeLogValue(args),
      }, 'ipc invoke start')
      try {
        const result = await listener(event, ...args)
        const durationMs = Date.now() - startedAt
        const summary = summarizeResult(result)
        const log = durationMs >= SLOW_IPC_THRESHOLD_MS || summary.ok === false ? logger.warn.bind(logger) : logger.debug.bind(logger)
        log({
          event: 'ipc.invoke.end',
          ipcRequestId,
          channel,
          senderId: event.sender.id,
          durationMs,
          ...summary,
        }, 'ipc invoke end')
        return result
      } catch (error) {
        logger.error({
          event: 'ipc.invoke.error',
          ipcRequestId,
          channel,
          senderId: event.sender.id,
          durationMs: Date.now() - startedAt,
          error,
        }, 'ipc invoke error')
        throw error
      }
    })
  }) as IpcMain['handle']
}
