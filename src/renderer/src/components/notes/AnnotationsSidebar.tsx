import { MessageSquare, RefreshCcw } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import {
  selectThreadsForCurrentNote,
  useAnnotationsStore,
  useNotesStore,
} from '../../store'

function statusLabel(status: string): string {
  switch (status) {
    case 'resolved':
      return '已解决'
    case 'relocated':
      return '已重定位'
    case 'orphaned':
      return '已失联'
    default:
      return '已附着'
  }
}

function statusClassName(status: string): string {
  switch (status) {
    case 'resolved':
      return 'bg-emerald-500/12 text-emerald-600 dark:text-emerald-300'
    case 'relocated':
      return 'bg-amber-500/12 text-amber-600 dark:text-amber-300'
    case 'orphaned':
      return 'bg-rose-500/12 text-rose-600 dark:text-rose-300'
    default:
      return 'bg-indigo-500/12 text-indigo-600 dark:text-indigo-300'
  }
}

function getAnchorPreview(exact?: string): string {
  const normalized = exact?.trim() ?? ''
  if (!normalized) {
    return '未记录锚点摘录'
  }

  return normalized.length > 120 ? `${normalized.slice(0, 120)}…` : normalized
}

export default function AnnotationsSidebar() {
  const currentNoteId = useNotesStore((s) => s.currentNoteId)
  const threads = useAnnotationsStore(useMemo(() => selectThreadsForCurrentNote(currentNoteId), [currentNoteId]))
  const activeAnnotationId = useAnnotationsStore((s) => s.activeAnnotationId)
  const error = useAnnotationsStore((s) => s.error)
  const isSyncing = useAnnotationsStore((s) => s.isSyncing)
  const setActiveAnnotationId = useAnnotationsStore((s) => s.setActiveAnnotationId)
  const addComment = useAnnotationsStore((s) => s.addComment)
  const resolve = useAnnotationsStore((s) => s.resolve)
  const reopen = useAnnotationsStore((s) => s.reopen)
  const requestReanchor = useAnnotationsStore((s) => s.requestReanchor)
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const listRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (!currentNoteId) {
      setActiveAnnotationId(null)
      return
    }

    if (activeAnnotationId && threads.some((thread) => thread.annotation.id === activeAnnotationId)) {
      return
    }

    setActiveAnnotationId(null)
  }, [activeAnnotationId, currentNoteId, setActiveAnnotationId, threads])

  useEffect(() => {
    if (!activeAnnotationId || !listRef.current) {
      return
    }

    const activeCard = listRef.current.querySelector<HTMLElement>(`[data-annotation-id="${activeAnnotationId}"]`)
    activeCard?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [activeAnnotationId])

  if (!currentNoteId) {
    return null
  }

  return (
    <aside className="flex w-80 shrink-0 flex-col border-l border-[var(--kb-border)] bg-[var(--surface)]">
      <div className="flex items-center justify-between border-b border-[var(--kb-border)] px-4 py-3">
        <div>
          <div className="text-sm font-semibold text-[var(--on-surface)]">批注</div>
          <div className="mt-0.5 text-xs text-[var(--on-surface-variant)]">
            {isSyncing ? '同步中…' : `${threads.length} 条线程`}
          </div>
        </div>
        <button
          type="button"
          onClick={() => void requestReanchor(currentNoteId)}
          className="inline-flex items-center gap-1 rounded-md border border-[var(--kb-border)] px-2 py-1 text-xs text-[var(--on-surface-variant)] transition hover:bg-[var(--kb-hover)] hover:text-[var(--on-surface)]"
        >
          <RefreshCcw size={12} />
          <span>重锚定</span>
        </button>
      </div>

      {error ? (
        <div className="border-b border-[var(--kb-border)] bg-rose-500/8 px-4 py-2 text-xs text-rose-600 dark:text-rose-300">
          {error}
        </div>
      ) : null}

      <div ref={listRef} className="flex-1 overflow-y-auto p-3">
        {threads.length === 0 ? (
          <div className="rounded-lg border border-dashed border-[var(--kb-border)] px-4 py-6 text-center text-sm text-[var(--on-surface-variant)]">
            当前笔记还没有批注
          </div>
        ) : (
          <div className="space-y-3">
            {threads.map((thread) => {
              const isActive = activeAnnotationId === thread.annotation.id
              const draft = drafts[thread.annotation.id] ?? ''
              const anchorPreview = getAnchorPreview(thread.annotation.anchor.selectors.textQuote?.exact)

              return (
                <section
                  key={thread.annotation.id}
                  data-annotation-id={thread.annotation.id}
                  className={`rounded-xl border p-3 transition ${
                    isActive
                      ? 'border-[var(--kb-accent)] bg-[var(--kb-hover)]'
                      : 'border-[var(--kb-border)] bg-[var(--kb-card)]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setActiveAnnotationId(thread.annotation.id)}
                    className="w-full text-left"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-2">
                        <MessageSquare size={14} className="mt-0.5 text-[var(--on-surface-variant)]" />
                        <div className="text-sm font-medium text-[var(--on-surface)]">
                          批注 {thread.annotation.id.slice(0, 8)}
                        </div>
                      </div>
                      <span className={`rounded-full px-2 py-0.5 text-[11px] ${statusClassName(thread.annotation.status)}`}>
                        {statusLabel(thread.annotation.status)}
                      </span>
                    </div>
                    <div className="mt-2 rounded-lg border border-[var(--kb-border)]/70 bg-[var(--surface)] px-3 py-2 text-xs leading-5 text-[var(--on-surface-variant)]">
                      {anchorPreview}
                    </div>
                  </button>

                  <div className="mt-3 space-y-2">
                    {thread.comments.length === 0 ? (
                      <div className="text-xs text-[var(--on-surface-variant)]">暂无评论</div>
                    ) : (
                      thread.comments.map((comment) => (
                        <div key={comment.id} className="rounded-lg bg-[var(--surface)] px-3 py-2 text-sm text-[var(--on-surface)]">
                          {comment.body}
                        </div>
                      ))
                    )}
                  </div>

                  <div className="mt-3 space-y-2">
                    <textarea
                      value={draft}
                      onFocus={() => setActiveAnnotationId(thread.annotation.id)}
                      onChange={(event) =>
                        setDrafts((state) => ({
                          ...state,
                          [thread.annotation.id]: event.target.value,
                        }))
                      }
                      placeholder="添加回复…"
                      className="min-h-20 w-full resize-y rounded-lg border border-[var(--kb-border)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--on-surface)] outline-none transition focus:border-[var(--kb-accent)]"
                    />
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        {thread.annotation.status === 'resolved' ? (
                          <button
                            type="button"
                            onClick={() => void reopen(thread.annotation.id)}
                            className="rounded-md border border-[var(--kb-border)] px-2 py-1 text-xs text-[var(--on-surface-variant)] transition hover:bg-[var(--kb-hover)] hover:text-[var(--on-surface)]"
                          >
                            重新打开
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => void resolve(thread.annotation.id)}
                            className="rounded-md border border-[var(--kb-border)] px-2 py-1 text-xs text-[var(--on-surface-variant)] transition hover:bg-[var(--kb-hover)] hover:text-[var(--on-surface)]"
                          >
                            标记解决
                          </button>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={async () => {
                          if (!draft.trim()) return
                          const ok = await addComment(thread.annotation.id, draft)
                          if (!ok) return
                          setDrafts((state) => ({ ...state, [thread.annotation.id]: '' }))
                        }}
                        className="rounded-md bg-[var(--kb-accent)] px-2.5 py-1 text-xs text-white transition hover:opacity-90"
                      >
                        发送
                      </button>
                    </div>
                  </div>
                </section>
              )
            })}
          </div>
        )}
      </div>
    </aside>
  )
}
