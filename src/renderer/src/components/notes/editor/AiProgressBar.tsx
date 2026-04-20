import { motion } from 'framer-motion'
import { Check, SkipForward } from 'lucide-react'
import {
  useAiEditStore,
  selectAiEditStatus,
  selectAiEditPlanSteps,
} from '../../../store'
import HypotrochoidLoader from '../../ui/HypotrochoidLoader'
import type { PlanStep } from '@/shared/ipc'

function truncateTarget(target: string, maxLen = 12): string {
  return target.length > maxLen ? target.slice(0, maxLen) + '…' : target
}

function StepIcon({ step, index }: { step: PlanStep; index: number }) {
  switch (step.status) {
    case 'completed':
      return <Check size={13} strokeWidth={2.5} />
    case 'in_progress':
      return <HypotrochoidLoader size={14} className="!gap-0 text-white" />
    case 'skipped':
      return <SkipForward size={12} strokeWidth={2} />
    default:
      return <>{index + 1}</>
  }
}

export function AiProgressBar() {
  const status = useAiEditStore(selectAiEditStatus)
  const planSteps = useAiEditStore(selectAiEditPlanSteps)

  if (status !== 'running' || planSteps.length === 0) return null

  const activeStep = planSteps.find((s) => s.status === 'in_progress')

  return (
    <motion.div
      key="ai-progress-bar"
      initial={{ opacity: 0, y: 4 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 4 }}
      transition={{ duration: 0.12, ease: [0.22, 1, 0.36, 1] }}
      className="ai-panel ai-progress-bar"
    >
      <div className="flex items-center px-1 py-1">
        {planSteps.map((step, i) => {
          const isCompleted = step.status === 'completed'
          const isActive = step.status === 'in_progress'
          const isSkipped = step.status === 'skipped'
          const isDone = isCompleted || isSkipped

          return (
            <div key={step.index} className="flex items-center flex-1 last:flex-none">
              <div className="flex flex-col items-center gap-1">
                <motion.div
                  className={`relative flex items-center justify-center w-7 h-7 rounded-full text-[11px] font-semibold transition-colors ${
                    isActive
                      ? 'bg-[var(--kb-accent)] text-white shadow-[0_0_0_3px_color-mix(in_srgb,var(--kb-accent)_20%,transparent)]'
                      : isCompleted
                        ? 'bg-[var(--kb-accent)] text-white'
                        : isSkipped
                          ? 'bg-[var(--on-surface)]/15 text-[var(--on-surface-variant)]'
                          : 'bg-[var(--on-surface)]/8 text-[var(--on-surface-variant)]'
                  }`}
                  animate={isActive ? { scale: [1, 1.06, 1] } : {}}
                  transition={isActive ? { duration: 1.8, repeat: Infinity, ease: 'easeInOut' } : {}}
                >
                  <StepIcon step={step} index={i} />
                </motion.div>
                <span
                  className={`text-[10px] leading-none whitespace-nowrap max-w-[60px] truncate ${
                    isActive
                      ? 'text-[var(--kb-accent)] font-medium'
                      : isDone
                        ? 'text-[var(--on-surface)]'
                        : 'text-[var(--on-surface-variant)]'
                  }`}
                  title={step.target}
                >
                  {truncateTarget(step.target)}
                </span>
              </div>

              {i < planSteps.length - 1 && (
                <div className="flex-1 h-px mx-1.5 mt-[-14px] relative overflow-hidden">
                  <div className="absolute inset-0 bg-[var(--on-surface)]/8 rounded-full" />
                  <motion.div
                    className="absolute inset-y-0 left-0 bg-[var(--kb-accent)] rounded-full"
                    initial={{ width: '0%' }}
                    animate={{ width: isDone ? '100%' : '0%' }}
                    transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
                  />
                </div>
              )}
            </div>
          )
        })}
      </div>

      {activeStep && (
        <div className="mt-1 text-[10px] text-[var(--on-surface-variant)] truncate text-center">
          步骤 {activeStep.index}/{planSteps.length}：{activeStep.target}
        </div>
      )}
    </motion.div>
  )
}
