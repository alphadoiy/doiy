import pino from 'pino'

type LogData = Record<string, unknown>

export type LogLevel = 'debug' | 'info' | 'warn' | 'error' | 'silent'

interface Logger {
  debug: (data: LogData, msg: string) => void
  info: (data: LogData, msg: string) => void
  warn: (data: LogData, msg: string) => void
  error: (data: LogData, msg: string) => void
}

const isDev = import.meta.env?.DEV ?? true
const rootLogger = pino({
  name: 'renderer',
  level: isDev ? 'debug' : 'info',
  timestamp: pino.stdTimeFunctions.isoTime,
  browser: {
    asObject: true,
  },
})

export function setLogLevel(level: LogLevel): void {
  rootLogger.level = level
}

export function getLogger(module: string): Logger {
  const scoped = rootLogger.child({ module })

  return {
    debug(data, msg) {
      scoped.debug(data, msg)
    },
    info(data, msg) {
      scoped.info(data, msg)
    },
    warn(data, msg) {
      scoped.warn(data, msg)
    },
    error(data, msg) {
      scoped.error(data, msg)
    },
  }
}
