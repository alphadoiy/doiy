export const DEFAULT_PREVIEW_MAX_CHARS = 1600

export function truncateText(value: string, maxLength: number, suffix = '…'): string {
  if (maxLength < 0) return value
  if (value.length <= maxLength) return value
  return `${value.slice(0, maxLength)}${suffix}`
}

export function stringifyPreview(value: unknown, maxLength = DEFAULT_PREVIEW_MAX_CHARS, fallback = '[unserializable result]'): string {
  if (typeof value === 'string') return truncateText(value, maxLength)

  try {
    const serialized = JSON.stringify(value, null, 2)
    return truncateText(serialized ?? String(value), maxLength)
  } catch {
    return fallback
  }
}

export function stringifyFull(value: unknown, fallback = '[unserializable result]'): string {
  if (typeof value === 'string') return value

  try {
    return JSON.stringify(value, null, 2) ?? String(value)
  } catch {
    return fallback
  }
}

export function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' ? value as Record<string, unknown> : null
}
