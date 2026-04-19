import { useEffect } from 'react'
import { motion } from 'framer-motion'
import { Check, X } from 'lucide-react'
import {
  useAiEditStore,
  selectAiEditStatus,
  selectAiEditDiffHunks,
} from '../../../store'

export function AiDiffReviewBar() {
  const status = useAiEditStore(selectAiEditStatus)
  const diffHunks = useAiEditStore(selectAiEditDiffHunks)
  const acceptAll = useAiEditStore((s) => s.acceptAll)
  const rejectAll = useAiEditStore((s) => s.rejectAll)

  useEffect(() => {
    if (status !== 'reviewing') return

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
  }, [status, acceptAll, rejectAll])

  if (status !== 'reviewing') return null

  const insertCount = diffHunks.filter((h) => h.type === 'insert').length
  const deleteCount = diffHunks.filter((h) => h.type === 'delete').length

  const parts: string[] = []
  if (insertCount > 0) parts.push(`${insertCount} 处新增`)
  if (deleteCount > 0) parts.push(`${deleteCount} 处删除`)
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
