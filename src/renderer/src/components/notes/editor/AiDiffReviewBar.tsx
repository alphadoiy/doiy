import { useEffect } from 'react'
import { motion } from 'framer-motion'
import { Check, FileCheck2, X } from 'lucide-react'
import {
  useAiEditStore,
  selectAiEditStatus,
  selectAiEditSuggestions,
} from '../../../store'

export function AiDiffReviewBar() {
  const status = useAiEditStore(selectAiEditStatus)
  const suggestions = useAiEditStore(selectAiEditSuggestions)
  const acceptAll = useAiEditStore((s) => s.acceptAll)
  const rejectAll = useAiEditStore((s) => s.rejectAll)

  const canResolve = status === 'reviewing' || (status === 'running' && suggestions.length > 0)

  useEffect(() => {
    if (!canResolve) return

    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.preventDefault()
        rejectAll()
      } else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
        e.preventDefault()
        acceptAll()
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [canResolve, acceptAll, rejectAll])

  if (!canResolve) return null

  let insertCount = 0
  let deleteCount = 0
  let replaceCount = 0

  for (const suggestion of suggestions) {
    if (suggestion.kind === 'insert') insertCount += 1
    else if (suggestion.kind === 'delete') deleteCount += 1
    else replaceCount += 1
  }

  const parts: string[] = []
  if (insertCount > 0) parts.push(`+${insertCount}`)
  if (deleteCount > 0) parts.push(`-${deleteCount}`)
  if (replaceCount > 0) parts.push(`改写 ${replaceCount}`)
  const summary = parts.length > 0 ? parts.join(' · ') : '无可见差异'

  return (
    <motion.div
      key="ai-diff-review-bar"
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 8 }}
      transition={{ duration: 0.15, ease: [0.22, 1, 0.36, 1] }}
      className="ai-panel ai-panel--shadow ai-diff-review-bar"
    >
      <div className="ai-diff-review-bar__summary">
        <span className="ai-diff-review-bar__icon" aria-hidden="true">
          <FileCheck2 size={15} />
        </span>
        <div className="min-w-0">
          <div className="ai-diff-review-bar__title">审阅 AI 修改</div>
          <div className="ai-diff-review-bar__meta">
            {summary} · 在正文中逐处高亮，可单独接受或拒绝
          </div>
        </div>
      </div>

      <div className="ai-diff-review-bar__actions">
        <button
          type="button"
          onClick={rejectAll}
          title="拒绝全部修改（Esc）"
          className="ai-review-secondary-button"
        >
          <X size={13} />
          <span>拒绝</span>
        </button>

        <button
          type="button"
          onClick={acceptAll}
          title="接受全部修改（⌘↵）"
          className="ai-review-primary-button"
        >
          <Check size={13} />
          <span>接受</span>
        </button>
      </div>
    </motion.div>
  )
}
