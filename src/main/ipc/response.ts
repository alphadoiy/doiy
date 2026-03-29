export type IpcError = {
  code: string
  message: string
  details?: unknown
}

export type IpcSuccess<T> = {
  ok: true
  data: T
  error: null
}

export type IpcFailure = {
  ok: false
  data: null
  error: IpcError
}

export type IpcResponse<T> = IpcSuccess<T> | IpcFailure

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
