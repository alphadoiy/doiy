import { useEffect, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { AlertCircle, Check, ChevronDown, ChevronRight, Circle, Clock3, Hand, ListChecks, X } from 'lucide-react'
import type { ChatMessageToolPart } from '@/shared/ipc'
import { useChatStore } from '../../store/useChatStore'
import HypotrochoidLoader from '../ui/HypotrochoidLoader'
import ShinyText from '../ui/ShinyText/ShinyText'
import { ToolIcon } from './tool-icons'

type ToolCallCardProps = {
  part: ChatMessageToolPart
  initialExpanded?: boolean
  shinyTitle?: boolean
  shinyIcon?: boolean
}

type PlanStepPreview = {
  id?: string
  title?: string
  status?: string
  target?: string
  operation?: string
}

function parseJsonObject(value?: string): Record<string, unknown> | null {
  if (!value) return null
  try {
    const parsed = JSON.parse(value) as unknown
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? parsed as Record<string, unknown>
      : null
  } catch {
    return null
  }
}

function textValue(value: unknown): string | null {
  if (typeof value === 'string' && value.trim()) return value.trim()
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  return null
}

function getPlanPayload(part: ChatMessageToolPart): Record<string, unknown> | null {
  const output = parseJsonObject(part.output)
  if (!output) return null
  const nested = output.plan
  return nested && typeof nested === 'object' && !Array.isArray(nested)
    ? nested as Record<string, unknown>
    : output
}

function getPlanSteps(plan: Record<string, unknown> | null): PlanStepPreview[] {
  if (!plan || !Array.isArray(plan.steps)) return []
  return plan.steps
    .filter((step): step is Record<string, unknown> => Boolean(step && typeof step === 'object' && !Array.isArray(step)))
    .map((step) => ({
      id: textValue(step.id) ?? undefined,
      operation: textValue(step.operation) ?? undefined,
      status: textValue(step.status) ?? undefined,
      target: textValue(step.target) ?? undefined,
      title: textValue(step.title) ?? textValue(step.displayText) ?? undefined,
    }))
}

function stepIcon(status?: string) {
  if (status === 'completed') return <Check size={12} strokeWidth={2} />
  if (status === 'in_progress') return <Clock3 size={12} strokeWidth={2} />
  return <Circle size={10} strokeWidth={2} />
}

function getApprovalToolLabel(toolName?: string | null): string {
  switch (toolName) {
    case 'note_write_prepare':
      return '准备写入笔记'
    case 'knowledge_create_prepare':
      return '准备创建知识库文档'
    case 'note_write':
      return '写入笔记'
    case 'knowledge_create':
      return '创建知识库文档'
    case 'shell':
      return '执行命令'
    case 'wiki_write':
      return '写入 Wiki 页面'
    case 'wiki_delete':
      return '删除 Wiki 页面'
    default:
      return toolName ?? '工具调用'
  }
}

function getApprovalReason(part: ChatMessageToolPart, toolName?: string | null, fallbackReason?: string | null): string {
  if (toolName === 'note_write_prepare') {
    return getPrepareIntent(part) ?? '确认后 AI 会按该目标和范围生成内容并写入笔记。'
  }
  if (toolName === 'knowledge_create_prepare') {
    return getPrepareIntent(part) ?? '确认后 AI 会按该目标和范围生成内容并创建知识库文档。'
  }
  if (toolName === 'note_write') {
    return '将创建或更新一条笔记。执行前需要你确认。'
  }
  if (toolName === 'knowledge_create') {
    return '将在知识库中创建一个文档。执行前需要你确认。'
  }
  if (toolName === 'shell') {
    return '将执行本地 shell 命令。请确认命令、工作目录和运行方式后再执行。'
  }
  return fallbackReason || part.output || '该工具会修改本地数据，执行前需要你确认。'
}

function getPrepareIntent(part: ChatMessageToolPart): string | null {
  return textValue(part.approvalSubject?.intent)
}

function getPrepareRows(part: ChatMessageToolPart, toolName?: string | null): Array<{ label: string; value: string }> {
  if (toolName !== 'note_write_prepare' && toolName !== 'knowledge_create_prepare') return []
  const input = part.approvalSubject
  if (!input) return []
  const rows: Array<{ label: string; value: string }> = []

  const action = textValue(input.action)
  if (toolName === 'note_write_prepare' && action) {
    rows.push({ label: '操作', value: action === 'update' ? '更新笔记' : '创建笔记' })
  }

  const title = textValue(input.title)
  const noteId = textValue(input.noteId)
  const fileName = textValue(input.fileName)
  const folderId = textValue(input.folderId)
  const contentScope = textValue(input.contentScope)

  if (title) rows.push({ label: '标题', value: title })
  if (noteId && !title) rows.push({ label: '笔记', value: noteId })
  if (fileName) rows.push({ label: '文件', value: fileName })
  if (folderId) rows.push({ label: '目录', value: folderId })
  if (contentScope) rows.push({ label: '范围', value: contentScope })

  return rows
}

function getShellRows(part: ChatMessageToolPart): Array<{ label: string; value: string; mono?: boolean }> {
  const input = parseJsonObject(part.input)
  const subject = part.approvalSubject
  const command = textValue(subject?.command) ?? textValue(input?.command)
  const cwd = textValue(subject?.cwd) ?? textValue(input?.cwd)
  const runInBackground = textValue(subject?.runInBackground) ?? textValue(input?.runInBackground)
  const timeoutMs = textValue(subject?.timeoutMs) ?? textValue(input?.timeoutMs)
  const rows: Array<{ label: string; value: string; mono?: boolean }> = []

  if (command) rows.push({ label: '命令', value: command, mono: true })
  if (cwd) rows.push({ label: '目录', value: cwd, mono: true })
  if (runInBackground) rows.push({ label: '后台', value: runInBackground === 'true' ? '是' : '否' })
  if (timeoutMs) rows.push({ label: '超时', value: `${timeoutMs} ms` })
  return rows
}

function DetailRows({ rows }: { rows: Array<{ label: string; value: string; mono?: boolean }> }) {
  if (rows.length === 0) return null
  return (
    <div className="mt-3 divide-y divide-(--chat-tool-border) rounded-md border border-(--chat-tool-border) bg-(--chat-tool-bg)">
      {rows.map((row) => (
        <div key={row.label} className="grid grid-cols-[56px_1fr] gap-3 px-3 py-2 text-[12px] leading-5">
          <span className="text-(--outline-variant)">{row.label}</span>
          <span className={`min-w-0 break-words text-(--on-surface-variant) ${row.mono ? 'font-mono text-[11px]' : ''}`}>{row.value}</span>
        </div>
      ))}
    </div>
  )
}

function PlanPreview({ part }: { part: ChatMessageToolPart }) {
  const plan = getPlanPayload(part)
  const steps = getPlanSteps(plan)
  if (!plan && steps.length === 0) return null

  const goal = textValue(plan?.goal) ?? textValue(plan?.userGoal)
  const scope = textValue(plan?.scope) ?? textValue((plan?.scope as Record<string, unknown> | undefined)?.displayText)
  const checks = Array.isArray(plan?.verification)
    ? plan.verification.filter((item): item is string => typeof item === 'string').slice(0, 3)
    : Array.isArray(plan?.verificationChecklist)
      ? plan.verificationChecklist.filter((item): item is string => typeof item === 'string').slice(0, 3)
      : []

  return (
    <div className="rounded-md border border-(--chat-tool-border) bg-(--surface) px-3 py-2">
      <div className="mb-2 flex items-center gap-2 text-[11px] font-medium text-(--outline-variant)">
        <ListChecks size={13} strokeWidth={2} />
        <span>{goal ?? '执行计划'}</span>
        {scope && <span className="ml-auto max-w-[45%] truncate text-(--outline-variant)">{scope}</span>}
      </div>
      {steps.length > 0 && (
        <ol className="m-0 space-y-1 p-0">
          {steps.map((step, index) => (
            <li key={step.id ?? `${index}-${step.title ?? step.target ?? ''}`} className="grid grid-cols-[18px_1fr_auto] items-start gap-2 text-[12px] text-(--on-surface-variant)">
              <span className="mt-0.5 inline-flex h-[16px] w-[16px] items-center justify-center text-(--outline-variant)">
                {stepIcon(step.status)}
              </span>
              <span className="min-w-0">
                <span className="block truncate">{step.title ?? step.target ?? `步骤 ${index + 1}`}</span>
                {step.target && step.title && <span className="block truncate text-[11px] text-(--outline-variant)">{step.target}</span>}
              </span>
              {step.operation && <span className="text-[11px] text-(--outline-variant)">{step.operation}</span>}
            </li>
          ))}
        </ol>
      )}
      {checks.length > 0 && (
        <div className="mt-2 border-t border-(--chat-tool-border) pt-2 text-[11px] leading-5 text-(--outline-variant)">
          {checks.map((check) => (
            <div key={check} className="truncate">验收：{check}</div>
          ))}
        </div>
      )}
    </div>
  )
}

function ApprovalPreview({ part }: { part: ChatMessageToolPart }) {
  const approveToolCall = useChatStore((s) => s.approveToolCall)
  const rejectToolCall = useChatStore((s) => s.rejectToolCall)
  const [pendingAction, setPendingAction] = useState<'approve' | 'reject' | null>(null)
  if (!part.approval || part.approval.status === 'approved') return null
  const input = parseJsonObject(part.input)
  const approval = part.approval
  const reason = approval?.reason ?? textValue(input?.reason) ?? part.output
  const toolCall = input?.toolCall && typeof input.toolCall === 'object' && !Array.isArray(input.toolCall)
    ? input.toolCall as Record<string, unknown>
    : null
  const toolName = approval?.toolName ?? textValue(toolCall?.name)
  const toolLabel = getApprovalToolLabel(toolName)
  const approvalReason = getApprovalReason(part, toolName, reason)
  const prepareRows = getPrepareRows(part, toolName)
  const shellRows = toolName === 'shell' ? getShellRows(part) : []
  const isPrepareApproval = toolName === 'note_write_prepare' || toolName === 'knowledge_create_prepare'
  const isPending = approval?.status === 'pending'
  const approveLabel = isPrepareApproval ? '确认并继续' : '执行'

  const handleApprove = async () => {
    if (!approval || pendingAction) return
    setPendingAction('approve')
    try {
      await approveToolCall(approval)
    } finally {
      setPendingAction(null)
    }
  }

  const handleReject = async () => {
    if (!approval || pendingAction) return
    setPendingAction('reject')
    try {
      await rejectToolCall(approval, '用户拒绝执行该工具调用。')
    } finally {
      setPendingAction(null)
    }
  }

  return (
    <div className="text-[12px] text-(--on-surface-variant)">
      <div className="mb-2 flex items-center gap-2 font-medium text-(--on-surface)">
        <span className="min-w-0 flex-1 text-[13px]">{isPrepareApproval ? '确认准备内容' : '确认执行'}</span>
      </div>
      {!isPrepareApproval && <div className="text-[12px] text-(--on-surface-variant)">工具：{toolLabel}</div>}
      <div className="mt-1 leading-5 text-(--on-surface-variant)">{approvalReason}</div>
      <DetailRows rows={prepareRows} />
      <DetailRows rows={shellRows} />
      {isPending && approval && (
        <div className="mt-4 flex items-center justify-end gap-2 border-t border-(--chat-tool-border) pt-3">
          <button
            type="button"
            onClick={handleReject}
            disabled={Boolean(pendingAction)}
            className="inline-flex items-center gap-1 rounded border border-(--chat-tool-border) bg-transparent px-2.5 py-1 text-[11px] text-(--on-surface-variant) transition-colors hover:bg-(--hover-bg) disabled:opacity-40"
          >
            <X size={12} strokeWidth={2} />
            拒绝
          </button>
          <button
            type="button"
            onClick={handleApprove}
            disabled={Boolean(pendingAction)}
            className="inline-flex items-center gap-1 rounded border border-(--on-surface) bg-(--on-surface) px-3 py-1 text-[11px] font-medium text-(--surface) transition-opacity hover:opacity-90 disabled:opacity-40"
          >
            <Check size={12} strokeWidth={2} />
            {approveLabel}
          </button>
        </div>
      )}
    </div>
  )
}

export function ToolCallCard({ part, initialExpanded = false, shinyTitle = false, shinyIcon = false }: ToolCallCardProps) {
  const display = part.display
  const isPreparingApproval = part.phase === 'preparing_approval'
  const isPreparingTool = part.phase === 'preparing_tool'
  const isPendingApproval = part.phase === 'awaiting_approval' || part.approval?.status === 'pending'
  const isExecutionPending = part.phase === 'execution_pending'
  const isRejectedApproval = part.phase === 'rejected' || part.approval?.status === 'rejected'
  const isApprovalGate = isPendingApproval || isRejectedApproval
  const isPreExecution = isPreparingApproval || isPreparingTool || isPendingApproval || isExecutionPending
  const canExpand = Boolean(display?.expandable || isApprovalGate)
  const defaultExpanded = canExpand && (initialExpanded || Boolean(display?.defaultExpanded) || (part.status === 'running' && !isPreExecution) || isPendingApproval)
  const [expanded, setExpanded] = useState(defaultExpanded)
  const titleColor = part.status === 'error' ? 'var(--kb-danger-fg)' : 'var(--on-surface-variant)'
  const shineColor = part.status === 'error' ? 'var(--on-surface)' : 'var(--on-surface)'
  const title = display?.title ?? part.toolName
  const detail = display?.detail
  const detailLabel = detail
    ?? (isPreparingApproval
      ? '正在准备确认内容'
      : isPreparingTool
        ? '正在准备参数'
      : isPendingApproval
      ? '等待确认'
      : isExecutionPending
        ? '准备执行'
      : isRejectedApproval
        ? '已拒绝'
        : part.status === 'running' ? '运行中' : part.status === 'done' ? '完成' : '失败')
  const isActive = part.status === 'running' && !isPreExecution
  const isPlan = display?.variant === 'plan' || part.toolName === 'doiy_plan' || part.toolName === 'doiy_plan_update'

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
        {isPendingApproval ? (
          <Hand size={14} strokeWidth={2} className="shrink-0 text-(--on-surface-variant)" />
        ) : isPreparingApproval || isPreparingTool || isExecutionPending ? (
          <Clock3 size={14} strokeWidth={2} className="shrink-0 text-(--on-surface-variant)" />
        ) : (
          <ToolIcon toolName={part.toolName} status={part.status} size={14} shiny={shinyIcon && isActive} />
        )}
        <span className="min-w-0 flex-1 truncate">
          {shinyTitle && isActive ? (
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
        {isPendingApproval && (
          <span className="inline-flex items-center gap-1 text-[11px] text-(--outline-variant)">
            <Hand size={11} strokeWidth={2} />
            {detailLabel}
          </span>
        )}
        {isPreparingApproval && (
          <span className="inline-flex items-center gap-1 text-[11px] text-(--outline-variant)">
            <Clock3 size={11} strokeWidth={2} />
            {detailLabel}
          </span>
        )}
        {isPreparingTool && (
          <span className="inline-flex items-center gap-1 text-[11px] text-(--outline-variant)">
            <Clock3 size={11} strokeWidth={2} />
            {detailLabel}
          </span>
        )}
        {isExecutionPending && (
          <span className="inline-flex items-center gap-1 text-[11px] text-(--outline-variant)">
            <Clock3 size={11} strokeWidth={2} />
            {detailLabel}
          </span>
        )}
        {!isPreExecution && part.status === 'running' && (
          <span className="inline-flex items-center gap-1 text-[11px] text-(--outline-variant)">
            <HypotrochoidLoader size={11} className="!gap-0 text-(--on-surface-variant)" />
            {detailLabel}
          </span>
        )}
        {!isPreExecution && part.status === 'done' && <span className="text-[11px] text-(--outline-variant)">{detailLabel}</span>}
        {!isPreExecution && part.status === 'error' && (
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
            initial={{ gridTemplateRows: '0fr', opacity: 0 }}
            animate={{ gridTemplateRows: '1fr', opacity: 1 }}
            exit={{ gridTemplateRows: '0fr', opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="grid overflow-hidden"
          >
            <div className="min-h-0 overflow-hidden">
              <div className={`space-y-2 border-t border-(--chat-tool-border) px-3 py-3 ${isApprovalGate ? 'bg-(--chat-approval-bg)' : ''}`}>
                {isPlan && <PlanPreview part={part} />}
                <ApprovalPreview part={part} />
                {!isApprovalGate && part.input && (
                  <div>
                    <div className="mb-1 text-[11px] font-medium text-(--outline-variant)">输入</div>
                    <pre className="m-0 overflow-x-auto whitespace-pre-wrap rounded bg-(--kb-card) p-2 font-mono text-[12px] text-(--on-surface-variant)">
                      {part.input}
                    </pre>
                  </div>
                )}
                {!isApprovalGate && part.output && (
                  <div>
                    <div className="mb-1 text-[11px] font-medium text-(--outline-variant)">输出</div>
                    <pre className="m-0 overflow-x-auto whitespace-pre-wrap rounded bg-(--kb-card) p-2 font-mono text-[12px] text-(--on-surface-variant)">
                      {part.output}
                    </pre>
                  </div>
                )}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
