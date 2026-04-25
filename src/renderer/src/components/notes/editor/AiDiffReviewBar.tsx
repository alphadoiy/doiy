import { useEffect } from 'react'
import { motion } from 'framer-motion'
import { Check, X } from 'lucide-react'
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
  if (insertCount > 0) parts.push(`${insertCount} 处新增`)
  if (deleteCount > 0) parts.push(`${deleteCount} 处删除`)
  if (replaceCount > 0) parts.push(`${replaceCount} 处替换`)
  const summary = parts.length > 0 ? `AI 编辑了 ${parts.join('、')}` : 'AI 完成编辑'

  return (
    <motion.div
      key="ai-diff-review-bar"
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 8 }}
      transition={{ duration: 0.15, ease: [0.22, 1, 0.36, 1] }}
      className="ai-panel ai-panel--shadow ai-diff-review-bar"
    >
      <span className="text-sm text-[var(--on-surface-variant)] truncate">
        {summary}
      </span>

      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          onClick={rejectAll}
          className="flex items-center gap-1 px-3 py-1.5 rounded-md text-xs font-medium text-[var(--on-surface-variant)] hover:bg-[var(--hover-bg)] transition-colors"
        >
          <X size={13} />
          <span>拒绝</span>
          <kbd className="ml-1 text-[10px] opacity-50">Esc</kbd>
        </button>

        <button
          type="button"
          onClick={acceptAll}
          className="flex items-center gap-1 px-3 py-1.5 rounded-md text-xs font-medium text-white bg-[var(--kb-accent)] hover:opacity-90 transition-opacity"
        >
          <Check size={13} />
          <span>接受</span>
          <kbd className="ml-1 text-[10px] opacity-70">⌘↵</kbd>
        </button>
      </div>
    </motion.div>
  )
}
