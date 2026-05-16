import { useEffect, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { AlertCircle, ChevronDown, ChevronRight } from 'lucide-react'
import type { ChatMessageToolPart } from '@/shared/ipc'
import HypotrochoidLoader from '../ui/HypotrochoidLoader'
import ShinyText from '../ui/ShinyText/ShinyText'
import { ToolIcon } from './tool-icons'

type ToolCallCardProps = {
  part: ChatMessageToolPart
  initialExpanded?: boolean
  shinyTitle?: boolean
  shinyIcon?: boolean
}

export function ToolCallCard({ part, initialExpanded = false, shinyTitle = false, shinyIcon = false }: ToolCallCardProps) {
  const display = part.display
  const canExpand = Boolean(display?.expandable)
  const defaultExpanded = canExpand && (initialExpanded || Boolean(display?.defaultExpanded) || part.status === 'running')
  const [expanded, setExpanded] = useState(defaultExpanded)
  const titleColor = part.status === 'error' ? 'var(--kb-danger-fg)' : 'var(--on-surface-variant)'
  const shineColor = part.status === 'error' ? 'var(--on-surface)' : 'var(--on-surface)'
  const title = display?.title ?? part.toolName
  const detail = display?.detail
  const detailLabel = detail
    ?? (part.status === 'running' ? '运行中' : part.status === 'done' ? '完成' : '失败')

  useEffect(() => {
    if (defaultExpanded) setExpanded(true)
  }, [defaultExpanded, part.toolCallId])

  return (
    <div className="overflow-hidden rounded-lg border border-(--chat-tool-border) bg-(--chat-tool-bg)">
      <button
        type="button"
        className={`flex w-full items-center gap-2 border-0 bg-transparent px-3 py-2 text-left text-[12px] font-medium text-(--on-surface-variant) transition-colors duration-100 ${canExpand ? 'cursor-pointer hover:bg-(--hover-bg)' : 'cursor-default'}`}
        onClick={() => {
          if (canExpand) setExpanded(!expanded)
        }}
        aria-expanded={canExpand ? expanded : undefined}
      >
        <ToolIcon toolName={part.toolName} status={part.status} size={14} shiny={shinyIcon} />
        <span className="min-w-0 flex-1 truncate">
          {shinyTitle ? (
            <ShinyText
              text={title}
              speed={1.8}
              delay={0.45}
              color={titleColor}
              shineColor={shineColor}
              spread={110}
              pauseOnHover
              disabled={part.status === 'error'}
              className="max-w-full truncate align-bottom"
            />
          ) : (
            title
          )}
        </span>
        {part.status === 'running' && (
          <span className="inline-flex items-center gap-1 text-[11px] text-(--outline-variant)">
            <HypotrochoidLoader size={11} className="!gap-0 text-(--on-surface-variant)" />
            {detailLabel}
          </span>
        )}
        {part.status === 'done' && <span className="text-[11px] text-(--outline-variant)">{detailLabel}</span>}
        {part.status === 'error' && (
          <span className="inline-flex items-center gap-1 text-[11px] text-(--kb-danger-fg)">
            <AlertCircle size={11} strokeWidth={2} />
            {detailLabel}
          </span>
        )}
        {canExpand && (expanded ? <ChevronDown size={12} strokeWidth={2} /> : <ChevronRight size={12} strokeWidth={2} />)}
      </button>
      <AnimatePresence>
        {canExpand && expanded && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="overflow-hidden"
          >
            <div className="space-y-2 border-t border-(--chat-tool-border) px-3 py-2">
              {part.input && (
                <div>
                  <div className="mb-1 text-[11px] font-medium text-(--outline-variant)">输入</div>
                  <pre className="m-0 overflow-x-auto whitespace-pre-wrap rounded bg-(--kb-card) p-2 font-mono text-[12px] text-(--on-surface-variant)">
                    {part.input}
                  </pre>
                </div>
              )}
              {part.output && (
                <div>
                  <div className="mb-1 text-[11px] font-medium text-(--outline-variant)">输出</div>
                  <pre className="m-0 overflow-x-auto whitespace-pre-wrap rounded bg-(--kb-card) p-2 font-mono text-[12px] text-(--on-surface-variant)">
                    {part.output}
                  </pre>
                </div>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
