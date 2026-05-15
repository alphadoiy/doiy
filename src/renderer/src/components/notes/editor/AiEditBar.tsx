import { useCallback, useEffect, useRef, useState } from 'react'
import { motion } from 'framer-motion'
import { ArrowUp, FileText, Languages, Sparkles, X } from 'lucide-react'
import HypotrochoidLoader from '../../ui/HypotrochoidLoader'
import {
  useAiEditStore,
  selectAiEditStatus,
  selectAiEditAgentSteps,
  selectAiEditPlan,
  selectAiEditPlanSteps,
} from '../../../store'
import { useProseMirrorEditorContext } from './prosemirror-context'
import {
  shouldShowAiEditToolStatus,
} from '@/shared/aiEditPresentation'
import { pmSliceToMarkdown } from '@/shared/editor/config'
import { getAiEditBarRunningCopy } from './aiEditViewModel'

const QUICK_ACTIONS = [
  { id: 'polish', label: '润色', icon: Sparkles, prompt: '[润色] 请润色文档内容，提升表达质量和可读性，保持原意不变。' },
  { id: 'summarize', label: '总结', icon: FileText, prompt: '[总结] 请在文档末尾追加一段简明的总结，保留原文内容不变。' },
  { id: 'translate', label: '翻译', icon: Languages, prompt: '[翻译] 请将文档内容翻译为英文，保持原有格式和结构。' },
] as const

export interface AiEditBarViewProps {
  showBar?: boolean
  isRunning?: boolean
  hasSelection?: boolean
  inputValue: string
  runningPrefix?: string
  runningLabel?: string
  onInputChange: (value: string) => void
  onSubmit: (command: string) => void
  onCancel: () => void
  onClose: () => void
}

export function AiEditBarView({
  showBar = true,
  isRunning = false,
  hasSelection = false,
  inputValue,
  runningPrefix = 'AI 正在编辑',
  runningLabel = 'AI 思考中...',
  onInputChange,
  onSubmit,
  onCancel,
  onClose,
}: AiEditBarViewProps) {
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (showBar && inputRef.current) {
      inputRef.current.focus()
    }
  }, [showBar])

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault()
        onSubmit(inputValue)
      } else if (e.key === 'Escape') {
        e.preventDefault()
        if (isRunning) {
          onCancel()
        } else {
          onClose()
        }
      }
    },
    [inputValue, isRunning, onCancel, onClose, onSubmit],
  )

  const canSubmit = inputValue.trim().length > 0 && !isRunning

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
      <div className="ai-edit-bar__leading">
        <div className="ai-edit-bar__orb" aria-hidden="true">
          {isRunning ? (
            <HypotrochoidLoader size={15} className="!gap-0 text-[var(--on-surface)]" />
          ) : (
            <Sparkles size={15} />
          )}
        </div>

        <div className="ai-edit-bar__main">
          {isRunning ? (
            <div className="ai-edit-bar__running">
              <span className="ai-edit-bar__eyebrow">{runningPrefix}</span>
              <span className="ai-edit-bar__status">{runningLabel}</span>
            </div>
          ) : (
            <>
              <div className="ai-edit-bar__input-row">
                {hasSelection && (
                  <span className="ai-edit-bar__scope">
                    选区
                  </span>
                )}
                <input
                  ref={inputRef}
                  type="text"
                  value={inputValue}
                  onChange={(e) => onInputChange(e.target.value)}
                  onKeyDown={handleKeyDown}
                  placeholder={hasSelection ? '让 AI 修改选中的内容...' : 'Ask AI to edit this note...'}
                  className="ai-edit-bar__input"
                />
              </div>

              <div className="ai-edit-bar__chips" aria-label="AI quick actions">
                {QUICK_ACTIONS.map((action) => (
                  <button
                    key={action.id}
                    type="button"
                    onClick={() => onSubmit(action.prompt)}
                    title={action.label}
                    className="ai-edit-chip"
                  >
                    <action.icon size={12} />
                    <span>{action.label}</span>
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      </div>

      <div className="ai-edit-bar__actions">
        {isRunning ? (
          <button
            type="button"
            onClick={onCancel}
            title="取消"
            className="ai-edit-ghost-button"
          >
            <X size={14} />
            <span>取消</span>
          </button>
        ) : (
          <>
            <button
              type="button"
              onClick={() => onSubmit(inputValue)}
              disabled={!canSubmit}
              title="发送"
              className="ai-edit-send-button"
            >
              <ArrowUp size={15} />
            </button>
            <button
              type="button"
              onClick={onClose}
              title="关闭"
              className="ai-edit-icon-button"
            >
              <X size={14} />
            </button>
          </>
        )}
      </div>
    </motion.div>
  )
}

export function AiEditBar() {
  const { view, editorState } = useProseMirrorEditorContext()
  const status = useAiEditStore(selectAiEditStatus)
  const agentSteps = useAiEditStore(selectAiEditAgentSteps)
  const plan = useAiEditStore(selectAiEditPlan)
  const planSteps = useAiEditStore(selectAiEditPlanSteps)
  const showBar = useAiEditStore((s) => s.showBar)
  const startAiEdit = useAiEditStore((s) => s.startAiEdit)
  const cancel = useAiEditStore((s) => s.cancel)
  const closeBar = useAiEditStore((s) => s.closeBar)

  const [inputValue, setInputValue] = useState('')

  const hasSelection = editorState ? !editorState.selection.empty : false

  const handleSubmit = useCallback(
    (command: string) => {
      if (!view || !editorState || !command.trim()) return
      const docJson = editorState.doc.toJSON() as Record<string, unknown>

      let selectionMarkdown: string | undefined
      let selectionRange: { from: number; to: number } | undefined

      if (hasSelection) {
        const { from, to } = editorState.selection
        const docJsonString = JSON.stringify(docJson)
        selectionMarkdown = pmSliceToMarkdown(docJsonString, from, to) || editorState.doc.textBetween(from, to, '\n')
        selectionRange = { from, to }
      }

      startAiEdit(docJson, command.trim(), selectionMarkdown, selectionRange)
      setInputValue('')
    },
    [view, editorState, hasSelection, startAiEdit],
  )

  const isRunning = status === 'running'

  const lastTool = agentSteps[agentSteps.length - 1]
  const currentRunningTool = lastTool?.status === 'running' ? lastTool.toolName : null
  const toolRunning = shouldShowAiEditToolStatus(currentRunningTool) ? currentRunningTool : null
  const { runningPrefix, runningLabel } = getAiEditBarRunningCopy({ plan, planSteps, toolRunning })

  if (!showBar || status === 'reviewing') return null

  return (
    <AiEditBarView
      showBar={showBar}
      isRunning={isRunning}
      hasSelection={hasSelection}
      inputValue={inputValue}
      runningPrefix={runningPrefix}
      runningLabel={runningLabel}
      onInputChange={setInputValue}
      onSubmit={handleSubmit}
      onCancel={cancel}
      onClose={closeBar}
    />
  )
}
