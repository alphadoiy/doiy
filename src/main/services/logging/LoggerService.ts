import pino from 'pino'

const isDev = process.env.NODE_ENV !== 'production'

const rootLogger = pino({
  level: process.env.LOG_LEVEL ?? (isDev ? 'debug' : 'info'),
  base: {
    app: 'doiy',
    pid: process.pid,
  },
  transport: isDev
    ? {
        target: 'pino-pretty',
        options: {
          colorize: true,
          translateTime: 'HH:MM:ss.l',
          ignore: 'pid,hostname',
        },
      }
    : undefined,
})

export function getLogger(module: string) {
  return rootLogger.child({ module })
}

