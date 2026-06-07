import type {
  SandboxContainerOperation,
  SandboxContainerPackage,
  SandboxContainerSnapshot,
  SandboxContainerStorageItem,
} from '@/shared/ipc'
import {
  directorySize,
  normalizePackageName,
  packageNameFromSpec,
  type SandboxContainerInspectReport,
  unique,
} from './sandboxContainerUtils'

type BuildSandboxContainerSnapshotInput = {
  report: SandboxContainerInspectReport
  runtimeVersion?: string
  image: string
  runtimeStateRoot: string
  downloadsRoot: string
  cacheRoot: string
  tempRoot: string
  basePackageNames: Set<string>
  operation?: SandboxContainerOperation
  error?: string
}

export async function buildSandboxContainerSnapshot(input: BuildSandboxContainerSnapshotInput): Promise<SandboxContainerSnapshot> {
  const reverse = new Map<string, string[]>()
  for (const item of input.report.installed) {
    for (const dependency of item.metadata.requires_dist ?? []) {
      const name = packageNameFromSpec(dependency)
      reverse.set(name, [...(reverse.get(name) ?? []), item.metadata.name])
    }
  }

  const packages: SandboxContainerPackage[] = input.report.installed.map((item) => {
    const name = normalizePackageName(item.metadata.name)
    const source = input.basePackageNames.has(name) ? 'base' : item.requested ? 'user' : 'dependency'
    return {
      name: item.metadata.name,
      version: item.metadata.version,
      summary: item.metadata.summary,
      source,
      bytes: 0,
      protected: source === 'base' || source === 'dependency',
      requested: Boolean(item.requested),
      reverseDependencies: unique(reverse.get(name) ?? []),
    }
  })

  const storageItems: Array<SandboxContainerStorageItem & { root: string }> = [
    ['container', '运行容器', input.runtimeStateRoot, false],
    ['downloads', '下载缓存', input.downloadsRoot, true],
    ['pip-cache', 'pip 缓存', input.cacheRoot, true],
    ['temp', '临时文件', input.tempRoot, true],
  ].map(([category, label, root, clearable]) => ({ category, label, root, bytes: 0, clearable }) as SandboxContainerStorageItem & { root: string })
  for (const item of storageItems) {
    item.bytes = await directorySize(item.root)
  }
  const storage: SandboxContainerStorageItem[] = storageItems.map(({ root: _root, ...item }) => item)

  return {
    healthy: Boolean(input.runtimeVersion) && !input.error,
    runtimeVersion: input.runtimeVersion ? `${input.runtimeVersion} · Docker ${input.image}` : undefined,
    totalBytes: storage.reduce((sum, item) => sum + item.bytes, 0),
    storage,
    packages: packages.sort((a, b) => a.name.localeCompare(b.name)),
    operation: input.operation,
    error: input.error,
    updatedAt: Date.now(),
  }
}
