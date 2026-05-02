import { useEffect, useState } from 'react'
import type { WikiFileEntry } from '@/shared/ipc'
import { useKnowledgeActionsStore } from '../../store'
import MarkdownViewer from '../document-viewer/MarkdownViewer'

interface MarkdownPreviewPageProps {
  slug: string
  fallbackTitle?: string
}

export default function MarkdownPreviewPage({ slug, fallbackTitle }: MarkdownPreviewPageProps) {
  const [file, setFile] = useState<WikiFileEntry | null>(null)
  const [content, setContent] = useState<string>('')
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const readWikiFile = useKnowledgeActionsStore((s) => s.readWikiFile)

  useEffect(() => {
    let cancelled = false

    const load = async () => {
      setIsLoading(true)
      setError(null)
      const existing = await readWikiFile(slug)
      if (existing) {
        if (cancelled) return
        setFile(existing.file)
        setContent(existing.content)
        setIsLoading(false)
        return
      }

      if (!cancelled) {
        setError('Wiki 页面不存在，请先创建该页面。')
        setContent('')
        setIsLoading(false)
      }
    }

    void load()

    return () => {
      cancelled = true
    }
  }, [slug, readWikiFile])

  if (isLoading) {
    return (
      <div className="flex h-full items-center justify-center text-[var(--on-surface-variant)]">
        加载中...
      </div>
    )
  }

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-[var(--surface)]">
      <div className="border-b border-[var(--kb-border)] bg-[var(--surface)] px-6 py-4">
        <div className="flex items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="truncate text-2xl font-semibold text-[var(--on-surface)]">
              {file?.title ?? fallbackTitle ?? slug}
            </div>
            <div className="mt-1 text-xs text-[var(--on-surface-variant)]">{slug}.md</div>
          </div>
        </div>
        {error ? (
          <div className="mt-3 rounded-md border border-[var(--kb-danger-fg)]/25 bg-[var(--kb-danger-bg)] px-3 py-2 text-xs text-[var(--kb-danger-fg)]">
            {error}
          </div>
        ) : null}
      </div>

      <MarkdownViewer content={content} />
    </div>
  )
}
