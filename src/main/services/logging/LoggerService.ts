import fs from 'node:fs'
import path from 'node:path'
import type { App } from 'electron'
import pino from 'pino'

const isDev = process.env.NODE_ENV !== 'production'
const DEFAULT_LOG_DIR = path.resolve('.doiy', 'runtime', 'logs')
const REDACT_PATHS = [
  '*.apiKey',
  '*.api_key',
  '*.authorization',
  '*.headers.authorization',
  '*.token',
  '*.providerToken',
  '*.provider.token',
  '*.settings.token',
  '*.embeddingToken',
  '*.embedding.token',
  '*.password',
  '*.secret',
  '*.input.token',
  '*.input.apiKey',
  '*.payload.token',
  '*.payload.apiKey',
]

export type LogLevel = 'debug' | 'info' | 'warn' | 'error'

export type RendererLogInput = {
  level: LogLevel
  module: string
  message: string
  data?: Record<string, unknown>
  timestamp?: number
}

type LoggerData = Record<string, unknown>
type Logger = Record<LogLevel, (data: LoggerData, message: string) => void>

function ensureDir(dir: string): void {
  try {
    fs.mkdirSync(dir, { recursive: true })
  } catch {
    // Logging must never block startup.
  }
}

function createDestination(logDir: string): pino.DestinationStream {
  ensureDir(logDir)
  return pino.destination({
    dest: path.join(logDir, 'doiy-main.jsonl'),
    mkdir: true,
    sync: false,
  })
}

let logDir = DEFAULT_LOG_DIR
let rootLogger = pino({
  level: process.env.LOG_LEVEL ?? (isDev ? 'debug' : 'info'),
  timestamp: pino.stdTimeFunctions.isoTime,
  base: {
    app: 'doiy',
    process: 'main',
    pid: process.pid,
  },
  redact: {
    paths: REDACT_PATHS,
    censor: '[redacted]',
  },
}, createDestination(logDir))

export function initLogging(app: App): void {
  logDir = path.join(app.getPath('userData'), 'logs')
  rootLogger = pino({
    level: process.env.LOG_LEVEL ?? (isDev ? 'debug' : 'info'),
    timestamp: pino.stdTimeFunctions.isoTime,
    base: {
      app: 'doiy',
      process: 'main',
      pid: process.pid,
      version: app.getVersion(),
    },
    redact: {
      paths: REDACT_PATHS,
      censor: '[redacted]',
    },
  }, createDestination(logDir))
}

export function getLogDir(): string {
  return logDir
}

export function sanitizeLogValue(value: unknown, depth = 0): unknown {
  if (typeof value === 'string') {
    const redacted = value
      .replace(/sk-[A-Za-z0-9_-]{12,}/g, '[redacted-token]')
      .replace(/(authorization["'\s:=]+)(bearer\s+)?[A-Za-z0-9._~+/=-]{12,}/gi, '$1[redacted]')
      .replace(/((?:api[-_]?key|token|password|secret)["'\s:=]+)[A-Za-z0-9._~+/=-]{8,}/gi, '$1[redacted]')
    if (redacted.length > 20_000) return `${redacted.slice(0, 20_000)}\n...[truncated ${redacted.length - 20_000} chars]`
    return redacted
  }
  if (typeof value !== 'object' || value === null) return value
  if (depth >= 8) return '[max-depth]'
  if (Array.isArray(value)) return value.slice(0, 200).map((item) => sanitizeLogValue(item, depth + 1))

  const result: Record<string, unknown> = {}
  for (const [key, item] of Object.entries(value)) {
    if (/token|api[-_]?key|authorization|password|secret/i.test(key)) {
      result[key] = '[redacted]'
    } else {
      result[key] = sanitizeLogValue(item, depth + 1)
    }
  }
  return result
}

export function recordRendererLog(input: RendererLogInput): void {
  const logger = getLogger(input.module || 'renderer')
  const level = input.level === 'debug' || input.level === 'info' || input.level === 'warn' || input.level === 'error'
    ? input.level
    : 'info'
  const data = sanitizeLogValue(input.data)
  const record = data && typeof data === 'object' && !Array.isArray(data)
    ? data as Record<string, unknown>
    : {}
  logger[level]({
    process: 'renderer',
    rendererTimestamp: input.timestamp,
    ...record,
  }, input.message || 'renderer log')
}

export function getLogger(module: string) {
  return {
    debug(data: LoggerData, message: string): void {
      rootLogger.child({ module }).debug(data, message)
    },
    info(data: LoggerData, message: string): void {
      rootLogger.child({ module }).info(data, message)
    },
    warn(data: LoggerData, message: string): void {
      rootLogger.child({ module }).warn(data, message)
    },
    error(data: LoggerData, message: string): void {
      rootLogger.child({ module }).error(data, message)
    },
  } satisfies Logger
}
