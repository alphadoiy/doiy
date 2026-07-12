import { useEffect, useMemo, useState } from 'react'
import { FileText, ImageIcon, Table, Archive, File, Code } from 'lucide-react'
import type { ArtifactRef } from '@/shared/ipc'
import HypotrochoidLoader from '../ui/HypotrochoidLoader'
import MarkdownViewer from './MarkdownViewer'
import PdfViewer from './PdfViewer'

interface ArtifactViewerProps {
  artifact: ArtifactRef
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  const kb = bytes / 1024
  if (kb < 1024) return `${kb.toFixed(1)} KB`
  return `${(kb / 1024).toFixed(1)} MB`
}

function ArtifactIcon({ kind }: { kind: ArtifactRef['kind'] }) {
  const props = { size: 16, strokeWidth: 1.8, className: 'shrink-0 text-[var(--on-surface-variant)]' }
  if (kind === 'pdf' || kind === 'markdown' || kind === 'presentation' || kind === 'text') return <FileText {...props} />
  if (kind === 'html') return <Code {...props} />
  if (kind === 'image') return <ImageIcon {...props} />
  if (kind === 'spreadsheet') return <Table {...props} />
  if (kind === 'archive') return <Archive {...props} />
  return <File {...props} />
}

function UnsupportedPreview({ artifact }: { artifact: ArtifactRef }) {
  return (
    <div className="flex flex-1 items-center justify-center p-8">
      <div className="max-w-lg rounded-lg border border-[var(--kb-border)] bg-[var(--kb-card)] px-5 py-4 text-center">
        <div className="mb-3 inline-flex h-10 w-10 items-center justify-center rounded-md border border-[var(--kb-border)]">
          <ArtifactIcon kind={artifact.kind} />
        </div>
        <h3 className="text-[14px] font-semibold text-[var(--on-surface)]">{artifact.title}</h3>
        <p className="mt-2 text-[12px] leading-5 text-[var(--on-surface-variant)]">
          该类型暂不支持内嵌预览，文件已保存在本地。
        </p>
        <p className="mt-3 break-all rounded-md bg-[var(--kb-hover)] px-2 py-1.5 text-[11px] text-[var(--on-surface-variant)]">
          {artifact.path}
        </p>
      </div>
    </div>
  )
}

export default function ArtifactViewer({ artifact }: ArtifactViewerProps) {
  const [content, setContent] = useState<ArrayBuffer | string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError(null)
    setContent(null)

    void (async () => {
      if (!window.workbench) {
        setError('Workbench API not available')
        setLoading(false)
        return
      }

      const result = await window.workbench.readArtifact({ path: artifact.path })
      if (cancelled) return
      if (!result.ok) {
        setError(result.error.message)
        setLoading(false)
        return
      }
      setContent(result.data.content)
      setLoading(false)
    })()

    return () => {
      cancelled = true
    }
  }, [artifact.path])

  const objectUrl = useMemo(() => {
    if (!(content instanceof ArrayBuffer)) return null
    if (artifact.kind !== 'image') return null
    const blob = new Blob([content], { type: artifact.mimeType })
    return URL.createObjectURL(blob)
  }, [artifact.kind, artifact.mimeType, content])

  useEffect(() => {
    return () => {
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [objectUrl])

  if (loading) {
    return (
      <div className="flex flex-1 items-center justify-center">
        <HypotrochoidLoader size={32} label="加载产物..." decorative={false} className="text-[var(--on-surface-variant)]" />
      </div>
    )
  }

  if (error) {
    return (
      <div className="flex flex-1 items-center justify-center p-6">
        <div className="max-w-md rounded-lg border border-[var(--chat-error-border)] bg-[var(--chat-error-bg)] px-4 py-3 text-[13px] text-[var(--kb-danger-fg)]">
          {error}
        </div>
      </div>
    )
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex h-11 min-h-11 items-center gap-2 border-b border-[var(--kb-border)] bg-[var(--kb-card)] px-4">
        <ArtifactIcon kind={artifact.kind} />
        <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-[var(--on-surface)]">{artifact.title}</span>
        <span className="shrink-0 text-[11px] text-[var(--on-surface-variant)]">{formatBytes(artifact.fileSize)}</span>
      </header>

      {artifact.kind === 'pdf' && content instanceof ArrayBuffer ? (
        <PdfViewer content={content} />
      ) : artifact.kind === 'markdown' && typeof content === 'string' ? (
        <MarkdownViewer content={content} />
      ) : artifact.kind === 'html' && typeof content === 'string' ? (
        <iframe title={artifact.title} srcDoc={content} className="min-h-0 flex-1 border-0 bg-white" sandbox="" />
      ) : artifact.kind === 'text' && typeof content === 'string' ? (
        <pre className="m-0 min-h-0 flex-1 overflow-auto p-4 font-mono text-[12px] leading-5 text-[var(--on-surface)]">{content}</pre>
      ) : artifact.kind === 'image' && objectUrl ? (
        <div className="flex min-h-0 flex-1 items-center justify-center overflow-auto bg-[var(--surface-container)] p-4">
          <img src={objectUrl} alt={artifact.title} className="max-h-full max-w-full object-contain" />
        </div>
      ) : (
        <UnsupportedPreview artifact={artifact} />
      )}
    </div>
  )
}
