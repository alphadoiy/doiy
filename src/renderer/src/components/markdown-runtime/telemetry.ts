export type MarkdownMeasureName =
  | 'chat.markdown.runtime'
  | 'chat.markdown.parser'

export function measureSync<T>(_name: MarkdownMeasureName, fn: () => T): { result: T; duration: number } {
  const t0 = performance.now()
  const result = fn()
  return { result, duration: performance.now() - t0 }
}
