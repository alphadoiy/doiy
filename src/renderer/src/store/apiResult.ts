export type ApiErrorLike = { message: string } | string | null | undefined

export function getErrorMessage(error: ApiErrorLike, fallback: string): string {
  if (!error) return fallback
  return typeof error === 'string' ? error : error.message
}

export function getCaughtErrorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback
}
