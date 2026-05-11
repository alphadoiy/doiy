import { useMemo, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { Check, ChevronDown, Circle, CircleDashed, Sparkles } from 'lucide-react'
import {
  useAiEditStore,
  selectAiEditStatus,
  selectAiEditPlan,
  selectAiEditPlanSteps,
  selectAiEditPendingPlanReview,
} from '../../../store'
import HypotrochoidLoader from '../../ui/HypotrochoidLoader'
import type { PlanStep, PlanStepStatus } from '@/shared/ipc'
import {
  getAiEditIntentLabel,
  getAiEditScopeLabel,
} from '@/shared/aiEditPresentation'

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

function StatusIcon({ status }: { status: PlanStepStatus }) {
  switch (status) {
    case 'completed':
      return <Check size={12} strokeWidth={2.6} />
    case 'in_progress':
      return <HypotrochoidLoader size={12} className="!gap-0 text-[var(--kb-accent)]" />
    case 'skipped':
      return <CircleDashed size={12} strokeWidth={2.2} />
    default:
      return <Circle size={8} strokeWidth={2.4} />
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
        <span>{statusLabel(step.status)}</span>
      </div>
    </motion.li>
  )
}

export function AiProgressBar() {
  const status = useAiEditStore(selectAiEditStatus)
  const plan = useAiEditStore(selectAiEditPlan)
  const planSteps = useAiEditStore(selectAiEditPlanSteps)
  const pendingPlanReview = useAiEditStore(selectAiEditPendingPlanReview)
  const [collapsed, setCollapsed] = useState(false)

  const summary = useMemo(() => {
    const completed = planSteps.filter((step) => step.status === 'completed').length
    const activeStep = planSteps.find((step) => step.status === 'in_progress')
    if (activeStep) return activeStep.displayText || activeStep.title || activeStep.target
    if (completed === planSteps.length && planSteps.length > 0) return '所有任务已完成，正在整理审阅结果'
    if (plan) return `${getAiEditIntentLabel(plan.intent)} · ${getAiEditScopeLabel(plan.scope.kind)}`
    return `${planSteps.length} 个任务`
  }, [plan, planSteps])

  if (status !== 'running' || planSteps.length === 0 || pendingPlanReview) return null

  const completed = planSteps.filter((step) => step.status === 'completed').length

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
        onClick={() => setCollapsed((value) => !value)}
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
