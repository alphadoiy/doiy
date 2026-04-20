import { useCallback, useEffect, useRef, useState } from 'react'
import { motion } from 'framer-motion'
import { Sparkles, FileText, Languages, X } from 'lucide-react'
import HypotrochoidLoader from '../../ui/HypotrochoidLoader'
import {
  useAiEditStore,
  selectAiEditStatus,
  selectAiEditAgentSteps,
  selectAiEditPlanSteps,
} from '../../../store'
import { useProseMirrorEditorContext } from './prosemirror-context'

const QUICK_ACTIONS = [
  { id: 'polish', label: '润色', icon: Sparkles, prompt: '[润色] 请润色文档内容，提升表达质量和可读性，保持原意不变。' },
  { id: 'summarize', label: '总结', icon: FileText, prompt: '[总结] 请在文档末尾追加一段简明的总结，保留原文内容不变。' },
  { id: 'translate', label: '翻译', icon: Languages, prompt: '[翻译] 请将文档内容翻译为英文，保持原有格式和结构。' },
] as const

export function AiEditBar() {
  const { view, editorState } = useProseMirrorEditorContext()
  const status = useAiEditStore(selectAiEditStatus)
  const agentSteps = useAiEditStore(selectAiEditAgentSteps)
  const planSteps = useAiEditStore(selectAiEditPlanSteps)
  const showBar = useAiEditStore((s) => s.showBar)
  const startAiEdit = useAiEditStore((s) => s.startAiEdit)
  const cancel = useAiEditStore((s) => s.cancel)
  const closeBar = useAiEditStore((s) => s.closeBar)

  const inputRef = useRef<HTMLInputElement>(null)
  const [inputValue, setInputValue] = useState('')

  const hasSelection = editorState ? !editorState.selection.empty : false

  useEffect(() => {
    if (showBar && inputRef.current) {
      inputRef.current.focus()
    }
  }, [showBar])

  const handleSubmit = useCallback(
    (command: string) => {
      if (!view || !editorState || !command.trim()) return
      const docJson = editorState.doc.toJSON() as Record<string, unknown>

      let selectionMarkdown: string | undefined
      let selectionRange: { from: number; to: number } | undefined

      if (hasSelection) {
        const { from, to } = editorState.selection
        selectionMarkdown = editorState.doc.textBetween(from, to, '\n')
        selectionRange = { from, to }
      }

      startAiEdit(docJson, command.trim(), selectionMarkdown, selectionRange)
      setInputValue('')
    },
    [view, editorState, hasSelection, startAiEdit],
  )

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault()
        handleSubmit(inputValue)
      } else if (e.key === 'Escape') {
        e.preventDefault()
        if (status === 'running') {
          cancel()
        } else {
          closeBar()
        }
      }
    },
    [inputValue, handleSubmit, status, cancel, closeBar],
  )

  const isRunning = status === 'running'

  const lastTool = agentSteps[agentSteps.length - 1]
  const toolRunning = lastTool?.status === 'running' ? lastTool.toolName : null

  let runningLabel = 'AI 思考中...'
  if (planSteps.length > 0) {
    const completed = planSteps.filter((s) => s.status === 'completed').length
    const active = planSteps.find((s) => s.status === 'in_progress')
    if (active) {
      runningLabel = toolRunning
        ? `${active.target} · ${toolRunning}...（${completed}/${planSteps.length}）`
        : `${active.target}（${completed}/${planSteps.length}）`
    } else if (completed === planSteps.length) {
      runningLabel = `已完成全部 ${planSteps.length} 步`
    } else {
      runningLabel = toolRunning ? `${toolRunning}...` : `计划就绪（${planSteps.length} 步）`
    }
  } else if (toolRunning) {
    runningLabel = `${toolRunning}...`
  }

  if (!showBar) return null

  return (
    <motion.div
      key="ai-edit-bar"
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 8 }}
      transition={{ duration: 0.15, ease: [0.22, 1, 0.36, 1] }}
      className="ai-panel ai-panel--shadow ai-edit-bar"
    >
        <div className="flex items-center gap-2 flex-1 min-w-0">
          <Sparkles size={14} className="shrink-0 text-[var(--kb-accent)]" />

          {hasSelection && !isRunning && (
            <span className="shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium bg-[var(--kb-accent)]/10 text-[var(--kb-accent)]">
              选区
            </span>
          )}

          {isRunning ? (
            <div className="flex items-center gap-2 text-sm text-[var(--on-surface-variant)] flex-1">
              <HypotrochoidLoader size={14} className="!gap-0 shrink-0 text-[var(--kb-accent)]" />
              <span className="truncate">{runningLabel}</span>
            </div>
          ) : (
            <input
              ref={inputRef}
              type="text"
              value={inputValue}
              onChange={(e) => setInputValue(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="输入编辑指令..."
              className="flex-1 bg-transparent border-none outline-none text-sm text-[var(--on-surface)] placeholder-[var(--on-surface-variant)]/50"
            />
          )}
        </div>

        <div className="flex items-center gap-0.5 shrink-0">
          {!isRunning &&
            QUICK_ACTIONS.map((action) => (
              <button
                key={action.id}
                type="button"
                onClick={() => handleSubmit(action.prompt)}
                title={action.label}
                className="flex items-center gap-1 px-2 py-1 rounded text-xs text-[var(--on-surface-variant)] hover:bg-[var(--hover-bg)] transition-colors"
              >
                <action.icon size={13} />
                <span>{action.label}</span>
              </button>
            ))}

          {isRunning ? (
            <button
              type="button"
              onClick={cancel}
              title="取消"
              className="flex items-center gap-1 px-2 py-1 rounded text-xs text-[var(--on-surface-variant)] hover:bg-[var(--hover-bg)] transition-colors"
            >
              <X size={13} />
              <span>取消</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={closeBar}
              title="关闭"
              className="p-1 rounded text-[var(--on-surface-variant)] hover:bg-[var(--hover-bg)] transition-colors"
            >
              <X size={13} />
            </button>
          )}
        </div>
    </motion.div>
  )
}
