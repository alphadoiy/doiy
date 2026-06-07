import { type KeyboardEvent, useEffect, useMemo, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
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
      command: string
      cwd?: string
      envProfile?: string
    }
  | {
      kind: 'summary'
      text: string
    }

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

function buildApprovalPreview(pendingApproval: PendingChatToolApproval): ApprovalPreview | null {
  const input = parseRecord(pendingApproval.inputPreview)
  if (pendingApproval.approval.toolName === 'shell') {
    const command = textValue(input?.command)
    if (command) {
      return {
        kind: 'command',
        command,
        cwd: textValue(input?.cwd),
        envProfile: textValue(input?.envProfile),
      }
    }
  }

  const details = pendingApproval.approval.details
  if (typeof details === 'string' && details.trim()) return { kind: 'summary', text: details.trim() }

  const inputPreview = pendingApproval.inputPreview?.trim()
  if (!inputPreview) return null

  if (input) {
    const summary = Object.entries(input)
      .slice(0, 4)
      .map(([key, value]) => `${key}: ${typeof value === 'string' ? value : JSON.stringify(value)}`)
      .join('\n')
    return summary ? { kind: 'summary', text: summary } : null
  }

  return { kind: 'summary', text: inputPreview }
}

function getRiskLabel(riskLevel: PendingChatToolApproval['approval']['riskLevel']) {
  if (riskLevel === 'dangerous') return '高风险'
  if (riskLevel === 'review') return '需确认'
  return '低风险'
}

function shortenCommand(command: string) {
  return command.length > 48 ? `${command.slice(0, 45)}...` : command
}

function getRememberLabel(pendingApproval: PendingChatToolApproval, preview: ApprovalPreview | null) {
  if (preview?.kind === 'command') {
    return `是，本轮不再询问以 ${shortenCommand(preview.command)} 开头的命令`
  }

  return `是，本轮不再询问 ${pendingApproval.approval.toolName}`
}

type ApprovalAction = 'approve_once' | 'approve_session' | 'reject'
const APPROVAL_ACTIONS: ApprovalAction[] = ['approve_once', 'approve_session', 'reject']

export default function ToolApprovalPanel({ pendingApproval }: ToolApprovalPanelProps) {
  const approveToolCall = useChatStore((s) => s.approveToolCall)
  const rejectToolCall = useChatStore((s) => s.rejectToolCall)
  const [pendingAction, setPendingAction] = useState<'approve' | 'reject' | null>(null)
  const [selectedAction, setSelectedAction] = useState<ApprovalAction>('approve_once')
  const [rejectFeedback, setRejectFeedback] = useState('')

  useEffect(() => {
    setSelectedAction('approve_once')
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

  const handleReject = async (reason = '用户跳过了该工具调用。') => {
    if (!pendingApproval || pendingAction) return
    setPendingAction('reject')
    try {
      await rejectToolCall(pendingApproval.approval, reason)
    } finally {
      setPendingAction(null)
    }
  }

  const handleSubmit = async () => {
    if (selectedAction === 'approve_once') {
      await handleApprove(false)
      return
    }
    if (selectedAction === 'approve_session') {
      await handleApprove(true)
      return
    }

    await handleReject(rejectFeedback.trim() || '用户拒绝执行该工具调用。')
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.target instanceof HTMLTextAreaElement) return

    if (event.key === 'Enter') {
      event.preventDefault()
      void handleSubmit()
      return
    }

    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
    event.preventDefault()
    const direction = event.key === 'ArrowDown' ? 1 : -1
    const currentIndex = APPROVAL_ACTIONS.indexOf(selectedAction)
    const nextIndex = (currentIndex + direction + APPROVAL_ACTIONS.length) % APPROVAL_ACTIONS.length
    setSelectedAction(APPROVAL_ACTIONS[nextIndex])
  }

  return (
    <AnimatePresence>
      {pendingApproval && (
        <motion.div
          key={pendingApproval.approval.approvalId}
          initial={{ y: 10, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: 8, opacity: 0 }}
          transition={{ duration: 0.18, ease: 'easeOut' }}
          className="overflow-hidden rounded-xl border border-[color-mix(in_srgb,var(--on-surface)_10%,transparent)] bg-[color-mix(in_srgb,var(--surface)_97%,transparent)] px-3 py-3 shadow-[0_10px_24px_-22px_rgba(0,0,0,0.4)]"
          role="status"
          aria-live="polite"
          tabIndex={-1}
          onKeyDown={handleKeyDown}
        >
          <div>
            <div className="flex items-start justify-between gap-3">
              <h3 className="m-0 text-[13px] font-semibold leading-5 text-[var(--on-surface)]">
                {preview?.kind === 'command' ? '要执行这条命令吗？' : `要允许 ${pendingApproval.approval.toolName} 吗？`}
              </h3>
              <span className="shrink-0 rounded-md border border-[color-mix(in_srgb,var(--on-surface)_10%,transparent)] px-1.5 py-0.5 text-[10px] leading-4 text-[var(--on-surface-variant)]">
                {getRiskLabel(pendingApproval.approval.riskLevel)}
              </span>
            </div>
            {preview?.kind === 'command' ? (
              <pre className="doiy-scrollbar m-0 mt-2 max-h-20 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-[color-mix(in_srgb,var(--on-surface)_3%,transparent)] px-2 py-1.5 font-mono text-[12px] leading-5 text-[var(--outline-variant)]">
                {preview.command}
              </pre>
            ) : preview?.kind === 'summary' ? (
              <pre className="doiy-scrollbar m-0 mt-2 max-h-20 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-[color-mix(in_srgb,var(--on-surface)_3%,transparent)] px-2 py-1.5 text-[12px] leading-5 text-[var(--outline-variant)]">
                {preview.text}
              </pre>
            ) : null}
            <div className="mt-1.5 flex min-w-0 flex-wrap gap-x-3 gap-y-1 text-[11px] leading-4 text-[var(--outline-variant)]">
              {preview?.kind === 'command' && preview.cwd ? <span className="max-w-full truncate">目录：{preview.cwd}</span> : null}
              {preview?.kind === 'command' && preview.envProfile ? <span>环境：{preview.envProfile}</span> : null}
            </div>
          </div>

          <div className="mt-3 overflow-hidden rounded-lg bg-[color-mix(in_srgb,var(--on-surface)_4%,transparent)]">
            <button
              type="button"
              onClick={() => setSelectedAction('approve_once')}
              disabled={Boolean(pendingAction)}
              className={`flex min-h-8 w-full items-center gap-3 border-0 px-3 py-1.5 text-left transition-colors disabled:opacity-45 ${
                selectedAction === 'approve_once'
                  ? 'bg-[color-mix(in_srgb,var(--on-surface)_5%,transparent)]'
                  : 'bg-transparent hover:bg-[color-mix(in_srgb,var(--on-surface)_3%,transparent)]'
              }`}
            >
              <span className="w-4 shrink-0 text-[13px] leading-5 text-[var(--outline-variant)]">1.</span>
              <span className="min-w-0 flex-1 text-[12px] font-semibold leading-5 text-[var(--on-surface)]">是</span>
            </button>
            <button
              type="button"
              onClick={() => setSelectedAction('approve_session')}
              disabled={Boolean(pendingAction)}
              className={`flex min-h-8 w-full items-center gap-3 border-0 px-3 py-1.5 text-left transition-colors disabled:opacity-45 ${
                selectedAction === 'approve_session'
                  ? 'bg-[color-mix(in_srgb,var(--on-surface)_5%,transparent)]'
                  : 'bg-transparent hover:bg-[color-mix(in_srgb,var(--on-surface)_3%,transparent)]'
              }`}
            >
              <span className="w-4 shrink-0 text-[13px] leading-5 text-[var(--outline-variant)]">2.</span>
              <span className="min-w-0 flex-1 break-words text-[12px] font-semibold leading-5 text-[var(--on-surface)]">
                {getRememberLabel(pendingApproval, preview)}
              </span>
            </button>
            <div>
              <button
                type="button"
                onClick={() => setSelectedAction('reject')}
                disabled={Boolean(pendingAction)}
                className={`flex min-h-8 w-full items-center gap-3 border-0 px-3 py-1.5 text-left transition-colors disabled:opacity-45 ${
                  selectedAction === 'reject'
                    ? 'bg-[color-mix(in_srgb,var(--on-surface)_5%,transparent)]'
                    : 'bg-transparent hover:bg-[color-mix(in_srgb,var(--on-surface)_3%,transparent)]'
                }`}
              >
                <span className="w-4 shrink-0 text-[13px] leading-5 text-[var(--outline-variant)]">3.</span>
                <span className="min-w-0 flex-1 text-[12px] font-semibold leading-5 text-[var(--on-surface)]">
                  否，请告知 Doiy 如何调整
                </span>
              </button>
              {selectedAction === 'reject' && (
                <div className="px-3 pb-2 pl-10">
                  <textarea
                    value={rejectFeedback}
                    onChange={(event) => setRejectFeedback(event.target.value)}
                    placeholder="例如：换一种不需要执行命令的方式，或先解释风险。"
                    disabled={Boolean(pendingAction)}
                    rows={2}
                    className="doiy-scrollbar block max-h-20 min-h-10 w-full resize-none rounded-lg border border-[color-mix(in_srgb,var(--on-surface)_10%,transparent)] bg-[color-mix(in_srgb,var(--surface)_82%,transparent)] px-2.5 py-1.5 text-[12px] leading-5 text-[var(--on-surface)] outline-none transition-colors placeholder:text-[var(--outline-variant)] focus:border-[var(--ui-focus)] disabled:opacity-45"
                  />
                </div>
              )}
            </div>
          </div>

          <div className="mt-2.5 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => void handleReject()}
              disabled={Boolean(pendingAction)}
              className="h-8 rounded-lg border-0 bg-transparent px-2 text-[12px] font-medium text-[var(--on-surface-variant)] transition-colors hover:text-[var(--on-surface)] disabled:opacity-45"
            >
              跳过
            </button>
            <button
              type="button"
              onClick={handleSubmit}
              disabled={Boolean(pendingAction)}
              className="inline-flex h-8 items-center gap-1.5 rounded-full border-0 bg-[var(--on-surface)] px-3 text-[12px] font-semibold text-[var(--surface)] transition-opacity hover:opacity-90 disabled:opacity-45"
            >
              提交
              <span className="grid size-4 place-items-center rounded-full bg-[color-mix(in_srgb,var(--surface)_16%,transparent)]">
                <CornerDownLeft size={11} strokeWidth={2} />
              </span>
            </button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
