import { useEffect, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { AlertCircle, Check, ChevronDown, ChevronRight, Circle, Clock3, ListChecks, X } from 'lucide-react'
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
  if (toolName === 'note_write') {
    return '将创建或更新一条笔记。执行前需要你确认。'
  }
  if (toolName === 'knowledge_create') {
    return '将在知识库中创建一个文档。执行前需要你确认。'
  }
  return fallbackReason || part.output || '该工具会修改本地数据，执行前需要你确认。'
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
  const isPending = approval?.status === 'pending'
  const statusText = approval?.status === 'approved'
    ? '已授权'
    : approval?.status === 'rejected'
      ? '已拒绝'
      : '等待授权'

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
    <div className="chat-approval-card px-3 py-2 text-[12px] text-(--on-surface-variant)">
      <div className="mb-1.5 flex items-center gap-2 font-medium text-(--on-surface)">
        <span className="min-w-0 flex-1">确认执行</span>
        <span className="rounded border border-(--chat-tool-border) px-1.5 py-0.5 text-[11px] font-normal text-(--outline-variant)">{statusText}</span>
      </div>
      <div className="text-[12px] text-(--on-surface-variant)">工具：{toolLabel}</div>
      <div className="mt-1 leading-5 text-(--outline-variant)">{approvalReason}</div>
      {isPending && approval && (
        <div className="mt-3 flex items-center justify-end gap-1.5 border-t border-(--chat-tool-border) pt-2">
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
            执行
          </button>
        </div>
      )}
    </div>
  )
}

export function ToolCallCard({ part, initialExpanded = false, shinyTitle = false, shinyIcon = false }: ToolCallCardProps) {
  const display = part.display
  const isPendingApproval = part.approval?.status === 'pending'
  const isApprovalGate = Boolean(part.approval && part.approval.status !== 'approved')
  const canExpand = Boolean(display?.expandable || isApprovalGate)
  const defaultExpanded = canExpand && (initialExpanded || Boolean(display?.defaultExpanded) || part.status === 'running' || isPendingApproval)
  const [expanded, setExpanded] = useState(defaultExpanded)
  const titleColor = part.status === 'error' ? 'var(--kb-danger-fg)' : 'var(--on-surface-variant)'
  const shineColor = part.status === 'error' ? 'var(--on-surface)' : 'var(--on-surface)'
  const title = display?.title ?? part.toolName
  const detail = display?.detail
  const detailLabel = detail
    ?? (part.status === 'running' ? '运行中' : part.status === 'done' ? '完成' : '失败')
  const isActive = part.status === 'running' || isPendingApproval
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
        <ToolIcon toolName={part.toolName} status={part.status} size={14} shiny={shinyIcon && isActive} />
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
            initial={{ gridTemplateRows: '0fr', opacity: 0 }}
            animate={{ gridTemplateRows: '1fr', opacity: 1 }}
            exit={{ gridTemplateRows: '0fr', opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="grid overflow-hidden"
          >
            <div className="min-h-0 overflow-hidden">
              <div className="space-y-2 border-t border-(--chat-tool-border) px-3 py-2">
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
