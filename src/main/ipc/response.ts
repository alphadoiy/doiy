import type { IpcFailure, IpcSuccess } from '@/shared/ipc'

export type {
  IpcError,
  IpcSuccess,
  IpcFailure,
  IpcResponse
} from '@/shared/ipc'

export function ok<T>(data: T): IpcSuccess<T> {
  return { ok: true, data, error: null }
}

export function fail(code: string, message: string, details?: unknown): IpcFailure {
  return {
    ok: false,
    data: null,
    error: { code, message, details }
  }
}
