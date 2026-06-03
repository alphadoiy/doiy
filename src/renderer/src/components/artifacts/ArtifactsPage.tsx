import { Archive, Code, File, FileText, ImageIcon, Loader2, RefreshCw, Table, Trash2 } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'

import type { ArtifactFileKind, ArtifactRef } from '@/shared/ipc'
import { useTabStore } from '../../store/useTabStore'

const KIND_LABELS: Record<ArtifactFileKind | 'all', string> = {
  all: '全部',
  pdf: 'PDF',
  markdown: 'Markdown',
  html: 'HTML',
  image: '图片',
  spreadsheet: '表格',
  presentation: '演示文稿',
  text: '文本',
  archive: '压缩包',
  other: '其他',
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  const units = ['KB', 'MB', 'GB']
  let value = bytes / 1024
  let unitIndex = 0
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024
    unitIndex += 1
  }
  return `${value.toFixed(value >= 10 ? 0 : 1)} ${units[unitIndex]}`
}

function formatDate(timestamp: number): string {
  return new Intl.DateTimeFormat('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(timestamp))
}

function ArtifactIcon({ kind }: { kind: ArtifactFileKind }) {
  const props = { size: 18, strokeWidth: 1.7, className: 'shrink-0' }
  if (kind === 'image') return <ImageIcon {...props} />
  if (kind === 'spreadsheet') return <Table {...props} />
  if (kind === 'presentation') return <FileText {...props} />
  if (kind === 'archive') return <Archive {...props} />
  if (kind === 'html') return <Code {...props} />
  if (kind === 'pdf' || kind === 'markdown' || kind === 'text') return <FileText {...props} />
  return <File {...props} />
}

export default function ArtifactsPage() {
  const openArtifactInTab = useTabStore((state) => state.openArtifactInTab)
  const [artifacts, setArtifacts] = useState<ArtifactRef[]>([])
  const [selectedKind, setSelectedKind] = useState<ArtifactFileKind | 'all'>('all')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [deletingPath, setDeletingPath] = useState<string | null>(null)

  const loadArtifacts = useCallback(async () => {
    if (!window.workbench) return
    setLoading(true)
    setError(null)
    const result = await window.workbench.listArtifacts()
    if (result.ok) {
      setArtifacts(result.data.artifacts)
    } else {
      setError(result.error.message)
    }
    setLoading(false)
  }, [])

  useEffect(() => {
    void loadArtifacts()
  }, [loadArtifacts])

  const kinds = useMemo(() => {
    const values = new Set<ArtifactFileKind>(artifacts.map((artifact) => artifact.kind))
    return ['all', ...Array.from(values)] as Array<ArtifactFileKind | 'all'>
  }, [artifacts])

  const visibleArtifacts = useMemo(
    () => artifacts.filter((artifact) => selectedKind === 'all' || artifact.kind === selectedKind),
    [artifacts, selectedKind],
  )

  const handleDelete = useCallback(async (artifact: ArtifactRef) => {
    if (!window.workbench) return
    const confirmed = window.confirm(`删除产物「${artifact.title}」？`)
    if (!confirmed) return

    setDeletingPath(artifact.path)
    const result = await window.workbench.deleteArtifact({ path: artifact.path })
    if (result.ok) {
      setArtifacts((items) => items.filter((item) => item.path !== artifact.path))
    } else {
      setError(result.error.message)
    }
    setDeletingPath(null)
  }, [])

  return (
    <div className="flex h-full min-h-0 flex-col bg-[var(--surface)]">
      <header className="shrink-0 border-b border-[var(--kb-border)] px-5 py-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-[18px] font-semibold leading-tight text-[var(--on-surface)]">产物</h1>
            <p className="mt-1 text-[12px] text-[var(--on-surface-variant)]">
              {artifacts.length > 0 ? `${artifacts.length} 个可管理文件` : '对话生成的文件会出现在这里'}
            </p>
          </div>
          <button
            type="button"
            className="inline-flex h-9 items-center gap-2 rounded-md border border-[var(--kb-border)] bg-[var(--kb-card)] px-3 text-[13px] font-medium text-[var(--on-surface)] hover:bg-[var(--kb-hover)] disabled:opacity-50"
            onClick={() => void loadArtifacts()}
            disabled={loading}
          >
            <RefreshCw size={15} className={loading ? 'animate-spin' : ''} />
            刷新
          </button>
        </div>

        {kinds.length > 1 ? (
          <div className="mt-4 flex flex-wrap gap-1.5">
            {kinds.map((kind) => {
              const active = selectedKind === kind
              return (
                <button
                  key={kind}
                  type="button"
                  className={`rounded-md border px-2.5 py-1.5 text-[12px] transition-colors ${
                    active
                      ? 'border-[var(--on-surface)] bg-[var(--on-surface)] text-[var(--surface)]'
                      : 'border-[var(--kb-border)] text-[var(--on-surface-variant)] hover:bg-[var(--kb-hover)] hover:text-[var(--on-surface)]'
                  }`}
                  onClick={() => setSelectedKind(kind)}
                >
                  {KIND_LABELS[kind]}
                </button>
              )
            })}
          </div>
        ) : null}
      </header>

      <main className="min-h-0 flex-1 overflow-y-auto p-4">
        {error ? (
          <div className="mb-3 rounded-md border border-[var(--error)]/35 bg-[var(--error)]/8 px-3 py-2 text-[12px] text-[var(--error)]">
            {error}
          </div>
        ) : null}

        {loading ? (
          <div className="grid h-full place-items-center text-[13px] text-[var(--on-surface-variant)]">
            <span className="inline-flex items-center gap-2">
              <Loader2 size={16} className="animate-spin" />
              正在扫描产物
            </span>
          </div>
        ) : visibleArtifacts.length === 0 ? (
          <div className="grid h-full place-items-center">
            <div className="max-w-sm text-center">
              <FileText className="mx-auto mb-3 text-[var(--on-surface-variant)]" size={34} strokeWidth={1.4} />
              <div className="text-[14px] font-medium text-[var(--on-surface)]">暂无产物</div>
              <div className="mt-1 text-[12px] text-[var(--on-surface-variant)]">
                通过对话生成 PDF、HTML、图片或表格后，可以在这里查看和清理。
              </div>
            </div>
          </div>
        ) : (
          <div className="divide-y divide-[var(--kb-border)] rounded-md border border-[var(--kb-border)] bg-[var(--kb-card)]">
            {visibleArtifacts.map((artifact) => (
              <div
                key={artifact.path}
                className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-3 py-3 hover:bg-[var(--kb-hover)]"
              >
                <button
                  type="button"
                  className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] items-center gap-3 border-0 bg-transparent p-0 text-left"
                  onClick={() => void openArtifactInTab(artifact)}
                >
                  <span className="grid size-9 place-items-center rounded-md border border-[var(--kb-border)] text-[var(--on-surface)]">
                    <ArtifactIcon kind={artifact.kind} />
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate text-[13px] font-medium text-[var(--on-surface)]">{artifact.title}</span>
                    <span className="mt-1 block truncate text-[11px] text-[var(--on-surface-variant)]">
                      {KIND_LABELS[artifact.kind]} · {formatBytes(artifact.fileSize)} · {formatDate(artifact.updatedAt)} · {artifact.path}
                    </span>
                  </span>
                </button>

                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[var(--kb-border)] px-2.5 text-[12px] text-[var(--on-surface)] hover:bg-[var(--kb-active)]"
                    onClick={() => void openArtifactInTab(artifact)}
                  >
                    查看
                  </button>
                  <button
                    type="button"
                    className="grid size-8 place-items-center rounded-md border border-[var(--kb-border)] text-[var(--on-surface-variant)] hover:bg-[var(--kb-active)] hover:text-[var(--error)] disabled:opacity-45"
                    aria-label={`删除${artifact.title}`}
                    title="删除"
                    disabled={deletingPath === artifact.path}
                    onClick={() => void handleDelete(artifact)}
                  >
                    {deletingPath === artifact.path ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </main>
    </div>
  )
}
