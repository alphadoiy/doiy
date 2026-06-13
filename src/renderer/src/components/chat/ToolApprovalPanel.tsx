import { type KeyboardEvent, type ReactNode, useEffect, useMemo, useState } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { CornerDownLeft } from 'lucide-react'
import {
  type PendingChatToolApproval,
  useChatStore,
} from '../../store/useChatStore'

type ToolApprovalPanelProps = {
  pendingApproval: PendingChatToolApproval | null
}

type ApprovalPreview =
  | {
      kind: 'command'
      text: string
    }
  | {
      kind: 'summary'
      text: string
    }

const SUMMARY_KEYS = ['title', 'path', 'url', 'query', 'command', 'content'] as const

function parseRecord(value: string | undefined): Record<string, unknown> | null {
  if (!value?.trim()) return null
  try {
    const parsed = JSON.parse(value)
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? parsed as Record<string, unknown>
      : null
  } catch {
    return null
  }
}

function textValue(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

function pickSummaryText(input: Record<string, unknown>): string | undefined {
  for (const key of SUMMARY_KEYS) {
    const value = textValue(input[key])
    if (value) return value
  }
  return undefined
}

function isJsonLikeText(value: string) {
  const trimmed = value.trim()
  return trimmed.startsWith('{') || trimmed.startsWith('[')
}

function buildApprovalPreview(pendingApproval: PendingChatToolApproval): ApprovalPreview | null {
  const input = parseRecord(pendingApproval.inputPreview)

  if (pendingApproval.approval.toolName === 'shell') {
    const command = textValue(input?.command)
    return command ? { kind: 'command', text: command } : null
  }

  if (input) {
    const summary = pickSummaryText(input)
    if (summary) return { kind: 'summary', text: summary }
  }

  const details = textValue(pendingApproval.approval.details)
  if (details && !isJsonLikeText(details)) return { kind: 'summary', text: details }

  const inputPreview = pendingApproval.inputPreview?.trim()
  if (!inputPreview || isJsonLikeText(inputPreview)) return null

  return { kind: 'summary', text: inputPreview }
}

function getRiskLabel(riskLevel: PendingChatToolApproval['approval']['riskLevel']) {
  if (riskLevel === 'dangerous') return '高风险'
  if (riskLevel === 'review') return '需确认'
  return '低风险'
}

function ApprovalButton({
  children,
  disabled,
  onClick,
  variant = 'ghost',
}: {
  children: ReactNode
  disabled: boolean
  onClick: () => void
  variant?: 'ghost' | 'secondary' | 'primary'
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`inline-flex h-7 items-center justify-center gap-1.5 rounded-md px-2 text-[12px] font-medium leading-none transition-[background,color,opacity,transform] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ui-focus)] active:translate-y-px disabled:opacity-45 ${
        variant === 'primary'
          ? 'bg-[var(--on-surface)] text-[var(--surface)] hover:opacity-90'
          : variant === 'secondary'
            ? 'bg-[color-mix(in_srgb,var(--on-surface)_6%,transparent)] text-[var(--on-surface)] hover:bg-[color-mix(in_srgb,var(--on-surface)_9%,transparent)]'
            : 'bg-transparent text-[var(--on-surface-variant)] hover:bg-[color-mix(in_srgb,var(--on-surface)_4%,transparent)] hover:text-[var(--on-surface)]'
      }`}
    >
      {children}
    </button>
  )
}

function ApprovalPreviewLine({ preview }: { preview: ApprovalPreview }) {
  return (
    <div
      className="min-w-0 rounded-md border border-[color-mix(in_srgb,var(--on-surface)_8%,transparent)] bg-[color-mix(in_srgb,var(--on-surface)_2%,transparent)] px-2 py-1"
      title={preview.text}
    >
      <span
        className={`block truncate text-[12px] leading-5 text-[var(--on-surface)] ${
          preview.kind === 'command' ? 'font-mono' : 'font-sans'
        }`}
      >
        {preview.text}
      </span>
    </div>
  )
}

export default function ToolApprovalPanel({ pendingApproval }: ToolApprovalPanelProps) {
  const approveToolCall = useChatStore((s) => s.approveToolCall)
  const rejectToolCall = useChatStore((s) => s.rejectToolCall)
  const prefersReducedMotion = useReducedMotion()
  const [pendingAction, setPendingAction] = useState<'approve' | 'reject' | null>(null)
  const [feedbackOpen, setFeedbackOpen] = useState(false)
  const [rejectFeedback, setRejectFeedback] = useState('')

  useEffect(() => {
    setFeedbackOpen(false)
    setRejectFeedback('')
  }, [pendingApproval?.approval.approvalId])

  const preview = useMemo(
    () => pendingApproval ? buildApprovalPreview(pendingApproval) : null,
    [pendingApproval],
  )

  const handleApprove = async (remember = false) => {
    if (!pendingApproval || pendingAction) return
    setPendingAction('approve')
    try {
      await approveToolCall(pendingApproval.approval, { remember })
    } finally {
      setPendingAction(null)
    }
  }

  const handleReject = async (reason = '用户拒绝执行该工具调用。') => {
    if (!pendingApproval || pendingAction) return
    setPendingAction('reject')
    try {
      await rejectToolCall(pendingApproval.approval, reason)
    } finally {
      setPendingAction(null)
    }
  }

  const handleSubmitFeedback = async () => {
    await handleReject(rejectFeedback.trim() || '用户拒绝执行该工具调用。')
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.target instanceof HTMLTextAreaElement) return
    if (event.key !== 'Enter') return

    event.preventDefault()
    void handleApprove(false)
  }

  return (
    <AnimatePresence>
      {pendingApproval && (
        <motion.div
          key={pendingApproval.approval.approvalId}
          initial={prefersReducedMotion ? { opacity: 0 } : { y: 10, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={prefersReducedMotion ? { opacity: 0 } : { y: 8, opacity: 0 }}
          transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
          className="mx-auto w-full max-w-[620px] overflow-hidden rounded-lg border border-[var(--chat-input-border)] bg-[var(--chat-input-bg)] p-2.5 shadow-[0_10px_24px_-22px_rgba(0,0,0,0.45)] backdrop-blur-[16px]"
          role="region"
          aria-label="工具授权确认"
          aria-live="polite"
          tabIndex={-1}
          onKeyDown={handleKeyDown}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <h3 className="m-0 truncate text-[12px] font-semibold leading-4 text-[var(--on-surface)]">
                {preview?.kind === 'command' ? '执行命令' : `允许 ${pendingApproval.approval.toolName}`}
              </h3>
            </div>
            <span className="shrink-0 rounded border border-[color-mix(in_srgb,var(--on-surface)_8%,transparent)] bg-transparent px-1.5 py-0.5 text-[10px] font-medium leading-4 text-[var(--outline-variant)]">
              {getRiskLabel(pendingApproval.approval.riskLevel)}
            </span>
          </div>

          {preview ? (
            <div className="mt-1.5">
              <ApprovalPreviewLine preview={preview} />
            </div>
          ) : null}

          {feedbackOpen ? (
            <div className="mt-1.5">
              <textarea
                value={rejectFeedback}
                onChange={(event) => setRejectFeedback(event.target.value)}
                placeholder="告诉 Doiy 如何调整"
                disabled={Boolean(pendingAction)}
                rows={2}
                className="doiy-scrollbar block max-h-16 min-h-9 w-full resize-none rounded-md border border-[var(--chat-input-border)] bg-[color-mix(in_srgb,var(--chat-input-bg)_72%,var(--surface-container)_28%)] px-2 py-1.5 text-[12px] leading-5 text-[var(--on-surface)] outline-none transition-colors placeholder:text-[var(--outline-variant)] focus:border-[var(--ui-focus)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ui-focus)] disabled:opacity-45"
              />
            </div>
          ) : null}

          <div className="mt-2 flex flex-wrap items-center justify-end gap-1.5">
            <ApprovalButton
              onClick={() => void handleReject()}
              disabled={Boolean(pendingAction)}
            >
              拒绝
            </ApprovalButton>
            <ApprovalButton
              onClick={() => {
                if (feedbackOpen) {
                  void handleSubmitFeedback()
                  return
                }
                setFeedbackOpen(true)
              }}
              disabled={Boolean(pendingAction)}
            >
              {feedbackOpen ? '发送反馈' : '反馈'}
            </ApprovalButton>
            <ApprovalButton
              onClick={() => void handleApprove(true)}
              disabled={Boolean(pendingAction)}
              variant="secondary"
            >
              本轮允许
            </ApprovalButton>
            <ApprovalButton
              onClick={() => void handleApprove(false)}
              disabled={Boolean(pendingAction)}
              variant="primary"
            >
              {pendingAction ? '处理中' : '允许'}
              <span className="grid size-3.5 place-items-center rounded-full bg-[color-mix(in_srgb,var(--surface)_16%,transparent)]">
                <CornerDownLeft size={11} strokeWidth={2} />
              </span>
            </ApprovalButton>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
