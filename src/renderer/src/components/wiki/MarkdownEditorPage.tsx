import { useEffect, useMemo, useState } from 'react'
import { Check, Circle, RefreshCw } from 'lucide-react'
import MarkdownEditorShell from './MarkdownEditorShell'
import { pmJsonToMarkdown, plainTextOrMarkdownToPmJson } from '@/shared/editor/config'
import type { WikiFileEntry } from '@/shared/ipc'
import { useKnowledgeActionsStore } from '../../store'

type SaveStatus = 'unsaved' | 'saving' | 'saved'

const AUTOSAVE_DELAY_MS = 400

interface MarkdownEditorPageProps {
  slug: string
  fallbackTitle?: string
}

function SaveStatusIndicator({ status }: { status: SaveStatus }) {
  return (
    <div className="flex items-center gap-2 text-xs text-[var(--on-surface-variant)]">
      {status === 'unsaved' && (
        <>
          <Circle size={12} className="shrink-0" />
          <span>未保存</span>
        </>
      )}
      {status === 'saving' && (
        <>
          <RefreshCw size={12} className="shrink-0 animate-spin" />
          <span>保存中...</span>
        </>
      )}
      {status === 'saved' && (
        <>
          <Check size={12} className="shrink-0 text-green-500" />
          <span>已保存</span>
        </>
      )}
    </div>
  )
}

export default function MarkdownEditorPage({ slug, fallbackTitle }: MarkdownEditorPageProps) {
  const [file, setFile] = useState<WikiFileEntry | null>(null)
  const [contentPmJson, setContentPmJson] = useState<string>('')
  const [draftPmJson, setDraftPmJson] = useState<string>('')
  const [isLoading, setIsLoading] = useState(true)
  const [isSaving, setIsSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const readWikiFile = useKnowledgeActionsStore((s) => s.readWikiFile)
  const saveWikiFile = useKnowledgeActionsStore((s) => s.saveWikiFile)

  useEffect(() => {
    let cancelled = false

    const load = async () => {
      setIsLoading(true)
      setError(null)
      const result = await readWikiFile(slug)
      if (!result) {
        if (!cancelled) {
          setError('读取 Wiki 文件失败')
          setIsLoading(false)
        }
        return
      }

      if (cancelled) return
      const pmJson = plainTextOrMarkdownToPmJson(result.content)
      setFile(result.file)
      setContentPmJson(pmJson)
      setDraftPmJson(pmJson)
      setIsLoading(false)
    }

    void load()

    return () => {
      cancelled = true
    }
  }, [slug, readWikiFile])

  const hasUnsavedChanges = useMemo(
    () => !isLoading && draftPmJson !== '' && draftPmJson !== contentPmJson,
    [isLoading, draftPmJson, contentPmJson],
  )

  const saveStatus: SaveStatus = isSaving ? 'saving' : hasUnsavedChanges ? 'unsaved' : 'saved'

  useEffect(() => {
    if (!hasUnsavedChanges || isSaving || isLoading) return

    const timer = window.setTimeout(async () => {
      setIsSaving(true)
      setError(null)
      try {
        const markdown = pmJsonToMarkdown(draftPmJson)
        const savedFile = await saveWikiFile(slug, markdown)
        if (!savedFile) {
          setError('保存 Wiki 文件失败')
          setIsSaving(false)
          return
        }
        setFile(savedFile)
        setContentPmJson(draftPmJson)
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Unknown error')
      } finally {
        setIsSaving(false)
      }
    }, AUTOSAVE_DELAY_MS)

    return () => {
      window.clearTimeout(timer)
    }
  }, [hasUnsavedChanges, isSaving, isLoading, draftPmJson, slug, saveWikiFile])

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
          <SaveStatusIndicator status={saveStatus} />
        </div>
        {error ? (
          <div className="mt-3 rounded-md border border-[var(--kb-danger-fg)]/25 bg-[var(--kb-danger-bg)] px-3 py-2 text-xs text-[var(--kb-danger-fg)]">
            {error}
          </div>
        ) : null}
      </div>

      <MarkdownEditorShell
        initialContent={contentPmJson}
        onContentChange={setDraftPmJson}
      />
    </div>
  )
}
