/**
 * DatabaseBridge — runs in the main process.
 *
 * Receives serialized DB requests from utilityProcess workers via MessagePort,
 * executes them against the real better-sqlite3 connection, and sends results back.
 */

import type { UtilityProcess } from 'electron'
import type { DbProxyRequest, DbProxyResponse } from '@/shared/worker-protocol'
import { getDatabase } from './DatabaseService'

type AllowedDbMethod =
  | 'prepare.all'
  | 'prepare.get'
  | 'prepare.run'
  | 'exec'
  | 'pragma'

const ALLOWED_METHODS: Set<string> = new Set<AllowedDbMethod>([
  'prepare.all',
  'prepare.get',
  'prepare.run',
  'exec',
  'pragma',
])

function executeDbMethod(method: string, args: unknown[]): unknown {
  if (!ALLOWED_METHODS.has(method)) {
    throw new Error(`DB method not allowed: ${method}`)
  }

  const db = getDatabase()

  switch (method) {
    case 'prepare.all': {
      const [sql, ...params] = args as [string, ...unknown[]]
      return db.prepare(sql).all(...params)
    }
    case 'prepare.get': {
      const [sql, ...params] = args as [string, ...unknown[]]
      return db.prepare(sql).get(...params)
    }
    case 'prepare.run': {
      const [sql, ...params] = args as [string, ...unknown[]]
      const info = db.prepare(sql).run(...params)
      return { changes: info.changes, lastInsertRowid: Number(info.lastInsertRowid) }
    }
    case 'exec': {
      const [sql] = args as [string]
      db.exec(sql)
      return undefined
    }
    case 'pragma': {
      const [pragmaStr, options] = args as [string, Record<string, unknown>?]
      return db.pragma(pragmaStr, options)
    }
    default:
      throw new Error(`Unhandled DB method: ${method}`)
  }
}

export function bridgeDbRequests(worker: UtilityProcess): void {
  worker.on('message', (message: unknown) => {
    if (!message || typeof message !== 'object') return
    const msg = message as Record<string, unknown>
    if (msg.type !== 'db-request') return

    const request = msg as unknown as DbProxyRequest

    let result: unknown
    let error: string | undefined

    try {
      result = executeDbMethod(request.method, request.args)
    } catch (err) {
      error = err instanceof Error ? err.message : String(err)
    }

    const response: DbProxyResponse = {
      type: 'db-response',
      requestId: request.requestId,
      result,
      error,
    }

    worker.postMessage(response)
  })
}
