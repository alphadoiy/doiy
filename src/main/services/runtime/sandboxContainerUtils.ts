import { createHash } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'

export const DEFAULT_SANDBOX_CONTAINER_IMAGE = 'doiy/sandbox:document'
export const SANDBOX_CONTAINER_WORKDIR = '/workspace'

export type SandboxContainerInspectItem = {
  metadata: { name: string; version: string; summary?: string; requires_dist?: string[] }
  metadata_location?: string
  requested?: boolean
}

export type SandboxContainerInspectReport = { version: string; installed: SandboxContainerInspectItem[] }

export function normalizePackageName(value: string): string {
  return value.trim().toLowerCase().replace(/[-_.]+/g, '-')
}

export function assertAllowedPackageSpec(spec: string): string {
  const value = spec.trim()
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*(?:\[[A-Za-z0-9,._-]+\])?(?:\s*(?:===|==|~=|!=|<=|>=|<|>)\s*[A-Za-z0-9.*+!_-]+(?:\s*,\s*(?:===|==|~=|!=|<=|>=|<|>)\s*[A-Za-z0-9.*+!_-]+)*)?$/.test(value)) {
    throw new Error(`Unsupported Python package spec: ${spec}`)
  }
  return value
}

export function packageNameFromSpec(spec: string): string {
  const versionMarkerIndex = spec.search(/[<>=!~;]/)
  const extrasIndex = spec.indexOf('[')
  const splitIndex = [versionMarkerIndex, extrasIndex]
    .filter((index) => index >= 0)
    .sort((a, b) => a - b)[0]
  return normalizePackageName(splitIndex === undefined ? spec : spec.slice(0, splitIndex))
}

export async function directorySize(root: string): Promise<number> {
  let total = 0
  try {
    for (const entry of await fs.readdir(root, { withFileTypes: true })) {
      const fullPath = path.join(root, entry.name)
      if (entry.isDirectory()) total += await directorySize(fullPath)
      else if (entry.isFile()) total += (await fs.stat(fullPath)).size
    }
  } catch {
    return total
  }
  return total
}

export function unique(values: string[]): string[] {
  return [...new Set(values.map((value) => value.trim()).filter(Boolean))].sort()
}

export function sandboxContainerName(runtimeStateRoot: string): string {
  const hash = createHash('sha256').update(path.resolve(runtimeStateRoot)).digest('hex').slice(0, 12)
  return `doiy-sandbox-${hash}`
}
