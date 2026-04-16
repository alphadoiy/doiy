import path from 'node:path'

export function normalizePath(input: string): string {
  const trimmed = input.trim()
  if (!trimmed) throw new Error('Path is required.')
  return path.isAbsolute(trimmed) ? path.normalize(trimmed) : path.normalize(path.resolve(process.cwd(), trimmed))
}

export function toReadableFilePath(fullPath: string, roots: string[]): string {
  for (const root of roots) {
    const rel = path.relative(root, fullPath)
    if (!rel.startsWith('..') && !path.isAbsolute(rel)) {
      return rel || '.'
    }
  }
  return fullPath
}

export function isPathWithinRoots(fullPath: string, roots: string[]): boolean {
  const normalized = path.resolve(fullPath)
  return roots.some((root) => {
    const rel = path.relative(root, normalized)
    return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))
  })
}
