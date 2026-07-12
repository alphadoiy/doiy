import pino from 'pino'

type LogData = Record<string, unknown>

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

function forwardToMain(level: keyof Logger, module: string, data: LogData, msg: string): void {
  try {
    window.workbench?.recordRendererLog({
      level,
      module,
      message: msg,
      data,
      timestamp: Date.now(),
    })
  } catch {
    // Renderer logging should never affect UI code.
  }
}

export function getLogger(module: string): Logger {
  const scoped = rootLogger.child({ module })

  return {
    debug(data, msg) {
      scoped.debug(data, msg)
      if (isDev) forwardToMain('debug', module, data, msg)
    },
    info(data, msg) {
      scoped.info(data, msg)
      forwardToMain('info', module, data, msg)
    },
    warn(data, msg) {
      scoped.warn(data, msg)
      forwardToMain('warn', module, data, msg)
    },
    error(data, msg) {
      scoped.error(data, msg)
      forwardToMain('error', module, data, msg)
    },
  }
}
