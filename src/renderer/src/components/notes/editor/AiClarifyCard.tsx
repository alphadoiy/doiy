import { useCallback, useRef, useState } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { HelpCircle, Check, MessageSquare } from 'lucide-react'
import {
  useAiEditStore,
  selectAiEditPendingClarify,
} from '../../../store'

export function AiClarifyCard() {
  const pendingClarify = useAiEditStore(selectAiEditPendingClarify)
  const respondClarify = useAiEditStore((s) => s.respondClarify)

  const [customMode, setCustomMode] = useState(false)
  const [customValue, setCustomValue] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)

  const handleSelect = useCallback((optionId: string) => {
    respondClarify(optionId)
    setCustomMode(false)
    setCustomValue('')
  }, [respondClarify])

  const handleCustomSubmit = useCallback(() => {
    if (!customValue.trim()) return
    const defaultOption = pendingClarify?.options.find((o) => o.isDefault)
    respondClarify(defaultOption?.id ?? pendingClarify?.options[0]?.id ?? 'custom', customValue.trim())
    setCustomMode(false)
    setCustomValue('')
  }, [customValue, respondClarify, pendingClarify])

  if (!pendingClarify) return null

  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0, y: 6, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 6, scale: 0.98 }}
        transition={{ duration: 0.15, ease: [0.22, 1, 0.36, 1] }}
        className="ai-clarify-card"
      >
        <div className="flex items-start gap-2 mb-3">
          <HelpCircle size={16} className="shrink-0 mt-0.5 text-[var(--kb-accent)]" />
          <div className="flex-1 min-w-0">
            <p className="text-sm font-medium text-[var(--on-surface)]">
              {pendingClarify.question}
            </p>
            {pendingClarify.context && (
              <p className="mt-0.5 text-[11px] text-[var(--on-surface-variant)]">
                {pendingClarify.context}
              </p>
            )}
          </div>
        </div>

        <div className="flex flex-col gap-1.5">
          {pendingClarify.options.map((option) => (
            <button
              key={option.id}
              type="button"
              onClick={() => handleSelect(option.id)}
              className="ai-clarify-option group"
            >
              <div className="flex items-center gap-2 flex-1 min-w-0">
                <span className="text-xs font-medium text-[var(--on-surface)] group-hover:text-[var(--kb-accent)] transition-colors">
                  {option.label}
                </span>
                {option.isDefault && (
                  <span className="shrink-0 rounded px-1 py-px text-[9px] font-medium bg-[var(--kb-accent)]/10 text-[var(--kb-accent)]">
                    推荐
                  </span>
                )}
              </div>
              {option.description && (
                <p className="text-[10px] text-[var(--on-surface-variant)] mt-0.5">
                  {option.description}
                </p>
              )}
              <Check size={12} className="absolute right-2.5 top-1/2 -translate-y-1/2 opacity-0 group-hover:opacity-60 text-[var(--kb-accent)] transition-opacity" />
            </button>
          ))}
        </div>

        {pendingClarify.allowCustom && (
          <div className="mt-2 pt-2 border-t border-[var(--on-surface)]/8">
            {customMode ? (
              <div className="flex items-center gap-1.5">
                <input
                  ref={inputRef}
                  type="text"
                  value={customValue}
                  onChange={(e) => setCustomValue(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') { e.preventDefault(); handleCustomSubmit() }
                    if (e.key === 'Escape') { e.preventDefault(); setCustomMode(false); setCustomValue('') }
                  }}
                  placeholder="输入自定义方式..."
                  autoFocus
                  className="flex-1 bg-transparent border-none outline-none text-xs text-[var(--on-surface)] placeholder-[var(--on-surface-variant)]/50"
                />
                <button
                  type="button"
                  onClick={handleCustomSubmit}
                  disabled={!customValue.trim()}
                  className="px-2 py-0.5 rounded text-[10px] font-medium text-[var(--kb-accent)] hover:bg-[var(--kb-accent)]/10 transition-colors disabled:opacity-30"
                >
                  确定
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => { setCustomMode(true); setTimeout(() => inputRef.current?.focus(), 50) }}
                className="flex items-center gap-1.5 text-[11px] text-[var(--on-surface-variant)] hover:text-[var(--on-surface)] transition-colors"
              >
                <MessageSquare size={11} />
                <span>其他方式...</span>
              </button>
            )}
          </div>
        )}
      </motion.div>
    </AnimatePresence>
  )
}
