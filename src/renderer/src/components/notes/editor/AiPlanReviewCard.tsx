import { useCallback, useState } from 'react'
import { motion } from 'framer-motion'
import { Check, PencilLine, ShieldAlert, X } from 'lucide-react'
import {
  useAiEditStore,
  selectAiEditPendingPlanReview,
} from '../../../store'
import type { AiEditPlan } from '@/shared/ipc'

function intentLabel(intent: string): string {
  const labels: Record<string, string> = {
    polish: '润色',
    summarize: '总结',
    continue: '续写',
    expand: '扩写',
    shorten: '缩写',
    translate: '翻译',
    restructure: '结构调整',
    custom: '自定义',
  }
  return labels[intent] ?? intent
}

function scopeLabel(scope: string): string {
  const labels: Record<string, string> = {
    selection: '选区',
    paragraph: '段落',
    section: '章节',
    document: '全文',
    append: '追加',
  }
  return labels[scope] ?? scope
}

function planToEditableText(plan: AiEditPlan): string {
  return [
    `目标：${plan.userGoal}`,
    `范围：${scopeLabel(plan.scope.kind)} - ${plan.scope.displayText || plan.scope.anchor || plan.scope.reason}`,
    `不会改：${plan.assumptions.join('；') || '未说明'}`,
    '步骤：',
    ...plan.steps.map((step, index) => `${index + 1}. ${step.displayText || step.title}｜${step.operation}｜${step.expectedChange}`),
    `验收：${plan.verificationChecklist.join('；')}`,
  ].join('\n')
}

export function AiPlanReviewCard() {
  const pendingReview = useAiEditStore(selectAiEditPendingPlanReview)
  const respondPlanReview = useAiEditStore((s) => s.respondPlanReview)
  const [reviseMode, setReviseMode] = useState(false)
  const [feedback, setFeedback] = useState('')

  const handleApprove = useCallback(() => {
    respondPlanReview('approve')
  }, [respondPlanReview])

  const handleCancel = useCallback(() => {
    respondPlanReview('cancel')
  }, [respondPlanReview])

  const handleRevise = useCallback(() => {
    if (!feedback.trim()) return
    respondPlanReview('revise', feedback.trim())
    setFeedback('')
    setReviseMode(false)
  }, [feedback, respondPlanReview])

  if (!pendingReview) return null

  const { plan } = pendingReview
  const firstRisk = plan.risks.find((risk) => risk.trim()) ?? plan.approvalReason
  const checks = plan.verificationChecklist.slice(0, 3)
  const assumptions = plan.assumptions.slice(0, 2)

  return (
    <motion.div
      key="ai-plan-review-card"
      initial={{ opacity: 0, y: 6, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: 6, scale: 0.98 }}
      transition={{ duration: 0.15, ease: [0.22, 1, 0.36, 1] }}
      className="ai-panel ai-panel--shadow ai-clarify-card"
    >
      <div className="flex items-start gap-2 mb-3">
        <ShieldAlert size={16} className="shrink-0 mt-0.5 text-[var(--on-surface)]" />
        <div className="flex-1 min-w-0">
          <p className="text-sm font-medium text-[var(--on-surface)]">
            需要确认编辑计划
          </p>
          <p className="mt-0.5 text-[11px] text-[var(--on-surface-variant)]">
            {intentLabel(plan.intent)} · {scopeLabel(plan.scope.kind)} · {plan.approvalReason || plan.scope.reason}
          </p>
        </div>
      </div>

      <div className="space-y-2">
        <div className="rounded-md border border-[var(--on-surface)]/8 px-2.5 py-2">
          <div className="text-[11px] font-medium text-[var(--on-surface)] truncate">
            {plan.userGoal}
          </div>
          <div className="mt-1 text-[10px] text-[var(--on-surface-variant)] truncate">
            范围：{plan.scope.displayText || plan.scope.anchor || plan.scope.reason}
          </div>
          {assumptions.length > 0 && (
            <div className="mt-1 text-[10px] text-[var(--on-surface-variant)] truncate">
              不会改：{assumptions.join('；')}
            </div>
          )}
        </div>

        <div className="space-y-1">
          {plan.steps.map((step, index) => (
            <div key={step.id} className="flex items-start gap-2 text-[11px]">
              <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-[var(--on-surface)]/8 text-[9px] text-[var(--on-surface-variant)]">
                {index + 1}
              </span>
              <div className="min-w-0 flex-1">
                <div className="truncate text-[var(--on-surface)]">{step.displayText || step.title}</div>
                <div className="truncate text-[10px] text-[var(--on-surface-variant)]">
                  {step.operation} · {step.expectedChange}
                </div>
              </div>
            </div>
          ))}
        </div>

        {(firstRisk || checks.length > 0) && (
          <div className="border-t border-[var(--on-surface)]/8 pt-2 text-[10px] text-[var(--on-surface-variant)] space-y-0.5">
            {firstRisk && <div className="truncate">风险：{firstRisk}</div>}
            {checks.map((check) => (
              <div key={check} className="truncate">验收：{check}</div>
            ))}
          </div>
        )}
      </div>

      {reviseMode ? (
        <div className="mt-3 border-t border-[var(--on-surface)]/8 pt-2">
          <textarea
            value={feedback}
            onChange={(e) => setFeedback(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); handleRevise() }
              if (e.key === 'Escape') { e.preventDefault(); setReviseMode(false); setFeedback('') }
            }}
            autoFocus
            rows={6}
            placeholder="直接编辑计划，或告诉 AI 怎么调整..."
            className="w-full resize-none bg-transparent border-none outline-none text-xs leading-relaxed text-[var(--on-surface)] placeholder-[var(--on-surface-variant)]/50"
          />
          <div className="mt-1.5 flex items-center justify-end gap-1.5">
            <button
              type="button"
              onClick={() => { setReviseMode(false); setFeedback('') }}
              className="px-2 py-0.5 rounded text-[10px] text-[var(--on-surface-variant)] hover:bg-[var(--hover-bg)] transition-colors"
            >
              返回
            </button>
            <button
              type="button"
              onClick={handleRevise}
              disabled={!feedback.trim()}
              className="px-2 py-0.5 rounded text-[10px] font-medium text-[var(--on-surface)] hover:bg-[var(--hover-bg)] transition-colors disabled:opacity-30"
            >
              提交调整
            </button>
          </div>
        </div>
      ) : (
        <div className="mt-3 flex items-center justify-end gap-1.5 border-t border-[var(--on-surface)]/8 pt-2">
          <button
            type="button"
            onClick={handleCancel}
            className="flex items-center gap-1 px-2 py-1 rounded text-xs text-[var(--on-surface-variant)] hover:bg-[var(--hover-bg)] transition-colors"
          >
            <X size={12} />
            <span>取消</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setFeedback(planToEditableText(plan))
              setReviseMode(true)
            }}
            className="flex items-center gap-1 px-2 py-1 rounded text-xs text-[var(--on-surface-variant)] hover:bg-[var(--hover-bg)] transition-colors"
          >
            <PencilLine size={12} />
            <span>调整</span>
          </button>
          <button
            type="button"
            onClick={handleApprove}
            className="flex items-center gap-1 px-2.5 py-1 rounded text-xs font-medium text-[var(--surface)] bg-[var(--on-surface)] hover:opacity-90 transition-opacity"
          >
            <Check size={12} />
            <span>执行</span>
          </button>
        </div>
      )}
    </motion.div>
  )
}
