import { motion, AnimatePresence } from 'framer-motion'
import { Check } from 'lucide-react'
import {
  useAiEditStore,
  selectAiEditStatus,
  selectAiEditProgressStage,
  selectAiEditProgressMessage,
  selectAiEditProgressCurrentStep,
} from '../../../store'
import HypotrochoidLoader from '../../ui/HypotrochoidLoader'

const STAGES = [
  { key: 'understanding', label: '理解' },
  { key: 'planning', label: '规划' },
  { key: 'clarifying', label: '确认' },
  { key: 'executing', label: '执行' },
  { key: 'verifying', label: '验证' },
] as const

function getStageIndex(stage: string | null): number {
  if (!stage) return -1
  return STAGES.findIndex((s) => s.key === stage)
}

export function AiProgressBar() {
  const status = useAiEditStore(selectAiEditStatus)
  const stage = useAiEditStore(selectAiEditProgressStage)
  const message = useAiEditStore(selectAiEditProgressMessage)
  const currentStep = useAiEditStore(selectAiEditProgressCurrentStep)

  if (status !== 'running' || !stage) return null

  const activeIndex = getStageIndex(stage)

  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0, y: 4 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: 4 }}
        transition={{ duration: 0.12, ease: [0.22, 1, 0.36, 1] }}
        className="ai-progress-bar"
      >
        <div className="flex items-center px-1 py-1">
          {STAGES.map((s, i) => {
            const isCompleted = i < activeIndex
            const isActive = i === activeIndex
            return (
              <div key={s.key} className="flex items-center flex-1 last:flex-none">
                <div className="flex flex-col items-center gap-1">
                  <motion.div
                    className={`relative flex items-center justify-center w-7 h-7 rounded-full text-[11px] font-semibold transition-colors ${
                      isActive
                        ? 'bg-[var(--kb-accent)] text-white shadow-[0_0_0_3px_color-mix(in_srgb,var(--kb-accent)_20%,transparent)]'
                        : isCompleted
                          ? 'bg-[var(--kb-accent)] text-white'
                          : 'bg-[var(--on-surface)]/8 text-[var(--on-surface-variant)]'
                    }`}
                    animate={isActive ? { scale: [1, 1.06, 1] } : {}}
                    transition={isActive ? { duration: 1.8, repeat: Infinity, ease: 'easeInOut' } : {}}
                  >
                    {isCompleted ? (
                      <Check size={13} strokeWidth={2.5} />
                    ) : isActive ? (
                      <HypotrochoidLoader size={14} className="!gap-0 text-white" />
                    ) : (
                      i + 1
                    )}
                  </motion.div>
                  <span
                    className={`text-[10px] leading-none whitespace-nowrap ${
                      isActive
                        ? 'text-[var(--kb-accent)] font-medium'
                        : isCompleted
                          ? 'text-[var(--on-surface)]'
                          : 'text-[var(--on-surface-variant)]'
                    }`}
                  >
                    {s.label}
                  </span>
                </div>

                {i < STAGES.length - 1 && (
                  <div className="flex-1 h-px mx-1.5 mt-[-14px] relative overflow-hidden">
                    <div className="absolute inset-0 bg-[var(--on-surface)]/8 rounded-full" />
                    <motion.div
                      className="absolute inset-y-0 left-0 bg-[var(--kb-accent)] rounded-full"
                      initial={{ width: '0%' }}
                      animate={{ width: i < activeIndex ? '100%' : '0%' }}
                      transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
                    />
                  </div>
                )}
              </div>
            )
          })}
        </div>

        {(message || currentStep) && (
          <div className="mt-1 text-[10px] text-[var(--on-surface-variant)] truncate text-center">
            {currentStep
              ? `步骤 ${currentStep.index}/${currentStep.total}：${currentStep.description}`
              : message}
          </div>
        )}
      </motion.div>
    </AnimatePresence>
  )
}
