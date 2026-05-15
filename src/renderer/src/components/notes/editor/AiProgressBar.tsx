import { useMemo, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { Check, ChevronDown, CircleDashed, Clock3, Sparkles } from 'lucide-react'
import {
  useAiEditStore,
  selectAiEditStatus,
  selectAiEditPlan,
  selectAiEditPlanSteps,
  selectAiEditPendingPlanReview,
} from '../../../store'
import HypotrochoidLoader from '../../ui/HypotrochoidLoader'
import type { PlanStep, PlanStepStatus } from '@/shared/ipc'
import { getAiProgressSummary } from './aiEditViewModel'

function statusLabel(status: PlanStepStatus): string {
  switch (status) {
    case 'completed':
      return '完成'
    case 'in_progress':
      return '进行中'
    case 'skipped':
      return '跳过'
    default:
      return '等待'
  }
}

function StatusIcon({ status, size = 12 }: { status: PlanStepStatus; size?: number }) {
  switch (status) {
    case 'completed':
      return <Check size={size} strokeWidth={2.6} />
    case 'in_progress':
      return <HypotrochoidLoader size={size} className="!gap-0 text-[var(--on-surface)]" />
    case 'skipped':
      return <CircleDashed size={size} strokeWidth={2.2} />
    default:
      return <Clock3 size={size} strokeWidth={2.2} />
  }
}

function statusBadgeIconSize(status: PlanStepStatus): number {
  switch (status) {
    case 'completed':
      return 13
    case 'in_progress':
      return 14
    case 'pending':
      return 13
    default:
      return 13
  }
}

function stepDescription(step: PlanStep): string {
  if (step.expectedChange) return step.expectedChange
  if (step.rationale) return step.rationale
  return step.displayText || step.target
}

function StepRow({ step, index }: { step: PlanStep; index: number }) {
  const isActive = step.status === 'in_progress'
  const title = step.displayText || step.title || step.target

  return (
    <motion.li
      layout
      initial={{ opacity: 0, y: 7, scale: 0.985 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: -4, scale: 0.985 }}
      transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
      className={isActive ? 'ai-task-step ai-task-step--active' : `ai-task-step ai-task-step--${step.status}`}
    >
      <div className="ai-task-step__rail">
        <div className="ai-task-step__dot">
          <StatusIcon status={step.status} />
        </div>
      </div>
      <div className="ai-task-step__copy">
        <div className="ai-task-step__title">{title || `任务 ${index + 1}`}</div>
        <div className="ai-task-step__description">{stepDescription(step)}</div>
      </div>
      <div className={`ai-task-step__status ai-task-step__status--${step.status}`}>
        <span className="ai-task-step__status-icon" aria-hidden="true">
          <StatusIcon status={step.status} size={statusBadgeIconSize(step.status)} />
        </span>
        <span>{statusLabel(step.status)}</span>
      </div>
    </motion.li>
  )
}

export interface AiProgressBarViewProps {
  plan: ReturnType<typeof selectAiEditPlan>
  planSteps: PlanStep[]
  collapsed: boolean
  onCollapsedChange: (collapsed: boolean) => void
}

export function AiProgressBarView({
  plan,
  planSteps,
  collapsed,
  onCollapsedChange,
}: AiProgressBarViewProps) {
  const summary = useMemo(() => getAiProgressSummary(plan, planSteps), [plan, planSteps])
  const completed = planSteps.filter((step) => step.status === 'completed').length

  if (planSteps.length === 0) return null

  return (
    <motion.section
      key="ai-progress-bar"
      layout
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 8 }}
      transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
      className="ai-panel ai-panel--shadow ai-task-card"
    >
      <button
        type="button"
        className="ai-task-card__header"
        onClick={() => onCollapsedChange(!collapsed)}
        aria-expanded={!collapsed}
      >
        <span className="ai-task-card__orb" aria-hidden="true">
          <Sparkles size={14} />
        </span>
        <span className="ai-task-card__copy">
          <span className="ai-task-card__eyebrow">AI 正在编辑</span>
          <span className="ai-task-card__title">{summary}</span>
        </span>
        <span className="ai-task-card__meta">
          {completed}/{planSteps.length}
        </span>
        <ChevronDown className={collapsed ? 'ai-task-card__chevron' : 'ai-task-card__chevron ai-task-card__chevron--open'} size={14} />
      </button>

      <AnimatePresence initial={false}>
        {!collapsed && (
          <motion.ol
            layout
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
            className="ai-task-card__steps"
          >
            {planSteps.map((step, index) => (
              <StepRow key={step.id ?? step.index} step={step} index={index} />
            ))}
          </motion.ol>
        )}
      </AnimatePresence>
    </motion.section>
  )
}

export function AiProgressBar() {
  const status = useAiEditStore(selectAiEditStatus)
  const plan = useAiEditStore(selectAiEditPlan)
  const planSteps = useAiEditStore(selectAiEditPlanSteps)
  const pendingPlanReview = useAiEditStore(selectAiEditPendingPlanReview)
  const [collapsed, setCollapsed] = useState(false)

  if (status !== 'running' || planSteps.length === 0 || pendingPlanReview) return null

  return (
    <AiProgressBarView
      plan={plan}
      planSteps={planSteps}
      collapsed={collapsed}
      onCollapsedChange={setCollapsed}
    />
  )
}
