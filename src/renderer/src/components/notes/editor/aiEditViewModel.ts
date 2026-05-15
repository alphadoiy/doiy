import {
  getAiEditIntentLabel,
  getAiEditScopeLabel,
  getAiEditToolLabel,
} from '@/shared/aiEditPresentation'
import type { AiEditPlan, PlanStep } from '@/shared/ipc'

export function getAiEditBarRunningCopy({
  plan,
  planSteps,
  toolRunning,
}: {
  plan: AiEditPlan | null
  planSteps: PlanStep[]
  toolRunning: string | null
}) {
  const toolLabel = getAiEditToolLabel(toolRunning)
  let runningLabel = 'AI 思考中...'
  let runningPrefix = 'AI 正在编辑'

  if (planSteps.length > 0) {
    const completed = planSteps.filter((s) => s.status === 'completed').length
    const active = planSteps.find((s) => s.status === 'in_progress')
    if (active) {
      runningPrefix = '正在执行'
      runningLabel = `${active.displayText || active.title || active.target} · ${completed}/${planSteps.length}`
    } else if (completed === planSteps.length) {
      runningPrefix = '正在收尾'
      runningLabel = `已完成 ${planSteps.length} 步，准备审阅`
    } else {
      runningPrefix = '计划就绪'
      const planLabel = plan
        ? `${getAiEditIntentLabel(plan.intent)} · ${getAiEditScopeLabel(plan.scope.kind)}`
        : `${planSteps.length} 步`
      runningLabel = planLabel
    }
  } else if (toolRunning) {
    runningPrefix = toolLabel ? '正在处理' : 'AI 正在编辑'
    runningLabel = toolLabel ? `${toolLabel}中...` : 'AI 思考中...'
  }

  return { runningPrefix, runningLabel }
}

export function getAiProgressSummary(plan: AiEditPlan | null, planSteps: PlanStep[]): string {
  const completed = planSteps.filter((step) => step.status === 'completed').length
  const activeStep = planSteps.find((step) => step.status === 'in_progress')
  if (activeStep) return activeStep.displayText || activeStep.title || activeStep.target
  if (completed === planSteps.length && planSteps.length > 0) return '所有任务已完成，正在整理审阅结果'
  if (plan) return `${getAiEditIntentLabel(plan.intent)} · ${getAiEditScopeLabel(plan.scope.kind)}`
  return `${planSteps.length} 个任务`
}
