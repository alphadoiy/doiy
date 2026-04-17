/**
 * DatabaseProxy — runs inside a utilityProcess.
 *
 * Translates synchronous-looking DB calls into async message-port round-trips
 * back to the main process, where the real better-sqlite3 connection lives.
 */

import type { DbProxyRequest, DbProxyResponse } from '@/shared/worker-protocol'

type PendingRequest = {
  resolve: (value: unknown) => void
  reject: (error: Error) => void
}

let requestCounter = 0
const pending = new Map<string, PendingRequest>()
let sendMessage: ((msg: DbProxyRequest) => void) | null = null

export function initDatabaseProxy(sender: (msg: DbProxyRequest) => void): void {
  sendMessage = sender
}

export function handleDbResponse(response: DbProxyResponse): void {
  const entry = pending.get(response.requestId)
  if (!entry) return

  pending.delete(response.requestId)
  if (response.error) {
    entry.reject(new Error(response.error))
  } else {
    entry.resolve(response.result)
  }
}

export function dbQuery(method: string, ...args: unknown[]): Promise<unknown> {
  if (!sendMessage) {
    return Promise.reject(new Error('DatabaseProxy not initialized'))
  }

  const requestId = `dbp-${++requestCounter}-${Date.now()}`

  return new Promise((resolve, reject) => {
    pending.set(requestId, { resolve, reject })
    sendMessage!({ type: 'db-request', requestId, method, args })
  })
}
