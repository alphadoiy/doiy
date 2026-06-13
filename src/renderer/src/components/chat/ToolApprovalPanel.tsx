import { type KeyboardEvent, useEffect, useMemo, useState } from 'react'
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
      command: string
      cwd?: string
      envProfile?: string
    }
  | {
      kind: 'fields'
      fields: PreviewField[]
    }
  | {
      kind: 'summary'
      text: string
    }

type PreviewField = {
  key: string
  label: string
  value: string
  code?: boolean
}

const FIELD_LABELS: Record<string, string> = {
  command: '命令',
  content: '内容',
  cwd: '目录',
  envProfile: '环境',
  id: 'ID',
  limit: '数量',
  path: '路径',
  query: '查询',
  title: '标题',
  url: '链接',
}

const FIELD_PRIORITY = [
  'title',
  'path',
  'url',
  'query',
  'content',
  'command',
  'cwd',
  'envProfile',
  'limit',
  'id',
]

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

function stringifyFieldValue(value: unknown): string | undefined {
  if (typeof value === 'string') return value.trim() || undefined
  if (value === null || value === undefined) return undefined
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)

  try {
    return JSON.stringify(value, null, 2)
  } catch {
    return String(value)
  }
}

function humanizeFieldLabel(key: string) {
  return FIELD_LABELS[key] ?? key.replace(/[_-]+/g, ' ')
}

function isCodePreviewField(key: string, value: string) {
  return key === 'command'
    || key === 'path'
    || key === 'url'
    || value.startsWith('{')
    || value.startsWith('[')
}

function buildPreviewFields(input: Record<string, unknown>): PreviewField[] {
  const keys = Object.keys(input)
  const orderedKeys = [
    ...FIELD_PRIORITY.filter((key) => key in input),
    ...keys.filter((key) => !FIELD_PRIORITY.includes(key)),
  ]

  return orderedKeys
    .slice(0, 5)
    .flatMap((key): PreviewField[] => {
      const value = stringifyFieldValue(input[key])
      if (!value) return []
      return [{
        key,
        label: humanizeFieldLabel(key),
        value,
        code: isCodePreviewField(key, value),
      }]
    })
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

  if (input) {
    const fields = buildPreviewFields(input)
    if (fields.length > 0) return { kind: 'fields', fields }
  }

  const details = pendingApproval.approval.details
  if (typeof details === 'string' && details.trim()) return { kind: 'summary', text: details.trim() }

  const inputPreview = pendingApproval.inputPreview?.trim()
  if (!inputPreview) return null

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
    return `本轮不再询问：${shortenCommand(preview.command)}`
  }

  return `本轮不再询问 ${pendingApproval.approval.toolName}`
}

type ApprovalAction = 'approve_once' | 'approve_session' | 'reject'
const APPROVAL_ACTIONS: ApprovalAction[] = ['approve_once', 'approve_session', 'reject']

function getActionSubmitLabel(action: ApprovalAction) {
  if (action === 'approve_session') return '本轮允许'
  if (action === 'reject') return '发送反馈'
  return '允许本次'
}

function ApprovalOption({
  checked,
  disabled,
  index,
  label,
  onSelect,
}: {
  checked: boolean
  disabled: boolean
  index: number
  label: string
  onSelect: () => void
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={checked}
      onClick={onSelect}
      disabled={disabled}
      className={`flex min-h-9 w-full items-center gap-2 rounded-md border px-2.5 py-1.5 text-left transition-[background,border-color,transform,opacity] duration-150 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ui-focus)] active:translate-y-px disabled:opacity-45 ${
        checked
          ? 'border-[color-mix(in_srgb,var(--on-surface)_18%,transparent)] bg-[color-mix(in_srgb,var(--on-surface)_6%,transparent)]'
          : 'border-transparent bg-transparent hover:bg-[color-mix(in_srgb,var(--on-surface)_3%,transparent)]'
      }`}
    >
      <span className="w-4 shrink-0 text-right text-[11px] font-medium leading-5 tabular-nums text-[var(--outline-variant)]">
        {index}.
      </span>
      <span
        className={`grid size-3 shrink-0 place-items-center rounded-full border transition-colors ${
          checked
            ? 'border-[var(--on-surface)] bg-[var(--on-surface)] text-[var(--surface)]'
            : 'border-[color-mix(in_srgb,var(--on-surface)_18%,transparent)]'
        }`}
      />
      <span className="min-w-0 flex-1 truncate text-[12px] font-semibold leading-5 text-[var(--on-surface)]">{label}</span>
    </button>
  )
}

function ApprovalPreviewBlock({ preview }: { preview: ApprovalPreview | null }) {
  if (!preview) return null

  if (preview.kind === 'fields') {
    return (
      <div className="doiy-scrollbar grid max-h-36 gap-2 overflow-auto rounded-lg border border-[color-mix(in_srgb,var(--on-surface)_9%,transparent)] bg-[color-mix(in_srgb,var(--on-surface)_3%,transparent)] p-2.5">
        {preview.fields.map((field) => (
          <div key={field.key} className="grid gap-1">
            <div className="text-[10px] font-medium leading-4 text-[var(--outline-variant)]">{field.label}</div>
            <pre
              className={`doiy-scrollbar m-0 max-h-20 overflow-auto whitespace-pre-wrap break-words text-[12px] leading-5 text-[var(--on-surface)] ${
                field.code ? 'font-mono' : 'font-sans'
              }`}
            >
              {field.value}
            </pre>
          </div>
        ))}
      </div>
    )
  }

  return (
    <pre
      className={`doiy-scrollbar m-0 max-h-28 overflow-auto whitespace-pre-wrap break-words rounded-lg border border-[color-mix(in_srgb,var(--on-surface)_9%,transparent)] bg-[color-mix(in_srgb,var(--on-surface)_3%,transparent)] px-2.5 py-2 text-[12px] leading-5 text-[var(--on-surface)] ${
        preview.kind === 'command' ? 'font-mono' : 'font-sans'
      }`}
    >
      {preview.kind === 'command' ? preview.command : preview.text}
    </pre>
  )
}

export default function ToolApprovalPanel({ pendingApproval }: ToolApprovalPanelProps) {
  const approveToolCall = useChatStore((s) => s.approveToolCall)
  const rejectToolCall = useChatStore((s) => s.rejectToolCall)
  const prefersReducedMotion = useReducedMotion()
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
  const submitLabel = pendingAction ? '处理中' : getActionSubmitLabel(selectedAction)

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
          initial={prefersReducedMotion ? { opacity: 0 } : { y: 10, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={prefersReducedMotion ? { opacity: 0 } : { y: 8, opacity: 0 }}
          transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
          className="overflow-hidden rounded-xl border border-[color-mix(in_srgb,var(--on-surface)_11%,transparent)] bg-[color-mix(in_srgb,var(--surface)_92%,transparent)] p-3 shadow-[0_10px_26px_-24px_rgba(0,0,0,0.5)] backdrop-blur-xl"
          role="region"
          aria-label="工具授权确认"
          aria-live="polite"
          tabIndex={-1}
          onKeyDown={handleKeyDown}
        >
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h3 className="m-0 text-[13px] font-semibold leading-5 text-[var(--on-surface)]">
                {preview?.kind === 'command' ? '执行命令？' : `允许 ${pendingApproval.approval.toolName}？`}
              </h3>
              {pendingApproval.approval.reason ? (
                <p className="m-0 mt-1 truncate text-[11px] leading-4 text-[var(--on-surface-variant)]">
                  {pendingApproval.approval.reason}
                </p>
              ) : null}
            </div>
            <span className="shrink-0 rounded-md border border-[color-mix(in_srgb,var(--on-surface)_10%,transparent)] bg-[color-mix(in_srgb,var(--on-surface)_3%,transparent)] px-1.5 py-0.5 text-[10px] font-medium leading-4 text-[var(--on-surface-variant)]">
              {getRiskLabel(pendingApproval.approval.riskLevel)}
            </span>
          </div>

          <div className="mt-2.5">
            <ApprovalPreviewBlock preview={preview} />
            <div className="mt-1 flex min-w-0 flex-wrap gap-x-3 gap-y-1 text-[11px] leading-4 text-[var(--outline-variant)]">
              {preview?.kind === 'command' && preview.cwd ? <span className="max-w-full truncate">目录：{preview.cwd}</span> : null}
              {preview?.kind === 'command' && preview.envProfile ? <span>环境：{preview.envProfile}</span> : null}
            </div>
          </div>

          <div
            className="mt-2.5 grid gap-0.5 rounded-lg bg-[color-mix(in_srgb,var(--on-surface)_4%,transparent)] p-1"
            role="radiogroup"
            aria-label="选择授权方式"
          >
            <ApprovalOption
              checked={selectedAction === 'approve_once'}
              disabled={Boolean(pendingAction)}
              index={1}
              label="允许本次"
              onSelect={() => setSelectedAction('approve_once')}
            />
            <ApprovalOption
              checked={selectedAction === 'approve_session'}
              disabled={Boolean(pendingAction)}
              index={2}
              label={getRememberLabel(pendingApproval, preview)}
              onSelect={() => setSelectedAction('approve_session')}
            />
            <div>
              <ApprovalOption
                checked={selectedAction === 'reject'}
                disabled={Boolean(pendingAction)}
                index={3}
                label="拒绝并反馈"
                onSelect={() => setSelectedAction('reject')}
              />
              {selectedAction === 'reject' && (
                <div className="px-2 pb-2 pl-8 pt-1">
                  <textarea
                    value={rejectFeedback}
                    onChange={(event) => setRejectFeedback(event.target.value)}
                    placeholder="告诉 Doiy 如何调整"
                    disabled={Boolean(pendingAction)}
                    rows={2}
                    className="doiy-scrollbar block max-h-16 min-h-10 w-full resize-none rounded-md border border-[color-mix(in_srgb,var(--on-surface)_12%,transparent)] bg-[color-mix(in_srgb,var(--surface)_86%,transparent)] px-2.5 py-1.5 text-[12px] leading-5 text-[var(--on-surface)] outline-none transition-colors placeholder:text-[var(--outline-variant)] focus:border-[var(--ui-focus)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ui-focus)] disabled:opacity-45"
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
              className="h-8 rounded-lg border-0 bg-transparent px-2 text-[12px] font-medium text-[var(--on-surface-variant)] transition-colors hover:bg-[color-mix(in_srgb,var(--on-surface)_4%,transparent)] hover:text-[var(--on-surface)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ui-focus)] disabled:opacity-45"
            >
              跳过本次
            </button>
            <button
              type="button"
              onClick={handleSubmit}
              disabled={Boolean(pendingAction)}
              className="inline-flex h-8 items-center gap-1.5 rounded-full border-0 bg-[var(--on-surface)] px-3 text-[12px] font-semibold text-[var(--surface)] transition-[opacity,transform] hover:opacity-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ui-focus)] active:translate-y-px disabled:opacity-45"
            >
              {submitLabel}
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
