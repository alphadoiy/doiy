import { useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { AlertCircle, Check, ChevronDown, ChevronRight, Circle, Clock3, ListChecks } from 'lucide-react'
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
    <div className="py-1">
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

export function ToolCallCard({ part, initialExpanded = false, shinyTitle = false, shinyIcon = false }: ToolCallCardProps) {
  const display = part.display
  const isPendingApproval = part.approval?.status === 'pending'
  const isApprovalGate = Boolean(part.approval && part.approval.status !== 'approved')
  const canExpand = Boolean(display?.expandable && !isApprovalGate)
  const defaultExpanded = canExpand && (initialExpanded || Boolean(display?.defaultExpanded) || part.status === 'running' || isPendingApproval)
  const [expanded, setExpanded] = useState(defaultExpanded)
  const [userToggled, setUserToggled] = useState(false)
  const previousToolCallIdRef = useRef(part.toolCallId)
  const previousStatusRef = useRef(part.status)
  const titleColor = part.status === 'error' ? 'var(--kb-danger-fg)' : 'var(--on-surface-variant)'
  const shineColor = part.status === 'error' ? 'var(--on-surface)' : 'var(--on-surface)'
  const title = display?.title ?? part.toolName
  const detail = display?.detail
  const detailLabel = detail
    ?? (part.approval?.status === 'rejected'
      ? '已拒绝'
      : part.status === 'running'
        ? '运行中'
        : part.status === 'done'
          ? '完成'
          : '失败')
  const isActive = part.status === 'running' || isPendingApproval
  const isPlan = display?.variant === 'plan' || part.toolName === 'doiy_plan' || part.toolName === 'doiy_plan_update'

  useEffect(() => {
    const previousStatus = previousStatusRef.current
    const isNewToolCall = previousToolCallIdRef.current !== part.toolCallId

    if (isNewToolCall) {
      previousToolCallIdRef.current = part.toolCallId
      previousStatusRef.current = part.status
      setUserToggled(false)
      setExpanded(defaultExpanded)
      return
    }

    if (!canExpand) {
      previousStatusRef.current = part.status
      setExpanded(false)
      return
    }

    if (!userToggled) {
      if (isActive || part.status === 'error') {
        setExpanded(true)
      } else if (previousStatus === 'running' && part.status === 'done') {
        setExpanded(false)
      } else if (!defaultExpanded) {
        setExpanded(false)
      }
    }

    previousStatusRef.current = part.status
  }, [canExpand, defaultExpanded, isActive, part.status, part.toolCallId, userToggled])

  if (isPendingApproval) return null

  return (
    <div className="min-w-0">
      <button
        type="button"
        className={`flex min-h-7 w-full max-w-full items-center gap-2 rounded-md border-0 bg-transparent px-0 py-0.5 text-left text-[13px] font-medium text-(--on-surface-variant) transition-colors duration-100 ${canExpand ? 'cursor-pointer hover:text-(--on-surface)' : 'cursor-default'}`}
        onClick={() => {
          if (!canExpand) return
          setUserToggled(true)
          setExpanded(!expanded)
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
          <span className="inline-flex shrink-0 items-center gap-1 text-[11px] text-(--outline-variant)">
            <HypotrochoidLoader size={11} className="!gap-0 text-(--on-surface-variant)" />
            {detailLabel}
          </span>
        )}
        {part.status === 'done' && <span className="shrink-0 text-[11px] text-(--outline-variant)">{detailLabel}</span>}
        {part.status === 'error' && (
          <span className="inline-flex shrink-0 items-center gap-1 text-[11px] text-(--kb-danger-fg)">
            <AlertCircle size={11} strokeWidth={2} />
            {detailLabel}
          </span>
        )}
        {canExpand && (expanded ? (
          <ChevronDown size={13} strokeWidth={2} className="shrink-0 text-(--outline-variant)" />
        ) : (
          <ChevronRight size={13} strokeWidth={2} className="shrink-0 text-(--outline-variant)" />
        ))}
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
              <div className="ml-3 mt-1 space-y-2 border-l border-(--chat-tool-border) py-1.5 pl-5">
                {isPlan && <PlanPreview part={part} />}
                {!isApprovalGate && part.input && (
                  <div>
                    <div className="mb-1 text-[11px] font-medium text-(--outline-variant)">输入</div>
                    <pre className="doiy-scrollbar m-0 overflow-x-auto whitespace-pre-wrap rounded bg-(--kb-card) p-2 font-mono text-[12px] text-(--on-surface-variant)">
                      {part.input}
                    </pre>
                  </div>
                )}
                {!isApprovalGate && part.output && (
                  <div>
                    <div className="mb-1 text-[11px] font-medium text-(--outline-variant)">输出</div>
                    <pre className="doiy-scrollbar m-0 overflow-x-auto whitespace-pre-wrap rounded bg-(--kb-card) p-2 font-mono text-[12px] text-(--on-surface-variant)">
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
