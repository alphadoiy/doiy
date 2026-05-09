declare module 'node:fs' {
  export function readFileSync(path: string, encoding: 'utf8'): string
}

declare module 'node:path' {
  export function resolve(...paths: string[]): string
}

declare const process: {
  argv: string[]
  env: Record<string, string | undefined>
  pid: number
  exit(code?: number): never
  exitCode?: number
}

declare const console: {
  log(message?: unknown, ...optionalParams: unknown[]): void
  error(message?: unknown, ...optionalParams: unknown[]): void
}
