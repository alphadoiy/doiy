import pino from 'pino'

const isDev = process.env.NODE_ENV !== 'production'
const destination = pino.destination({
  sync: true,
})

const rootLogger = pino({
  level: process.env.LOG_LEVEL ?? (isDev ? 'debug' : 'info'),
  base: {
    app: 'doiy',
    pid: process.pid,
  },
}, destination)

export function getLogger(module: string) {
  return rootLogger.child({ module })
}
