import { useState } from 'react'
import type { AiEditPlan, PlanStep } from '@/shared/ipc'
import { AiEditBarView } from './AiEditBar'
import { AiProgressBarView } from './AiProgressBar'
import { getAiEditBarRunningCopy } from './aiEditViewModel'
import './ai-edit.css'

export default {
  title: 'Notes/AI Edit',
}

const plan: AiEditPlan = {
  intent: 'polish',
  scope: {
    kind: 'section',
    anchor: '项目复盘',
    displayText: '项目复盘段落',
    reason: '用户希望保留结构，只提升表达质量。',
  },
  userGoal: '把这段项目复盘改得更清晰，更适合分享给团队。',
  assumptions: ['保持 Markdown 层级不变', '不新增未验证事实'],
  requiresApproval: false,
  clarificationNeeded: false,
  steps: [
    {
      id: 'step-1',
      title: '梳理段落重点',
      target: '项目复盘',
      displayText: '梳理复盘段落重点',
      operation: 'rewrite',
      expectedChange: '压缩重复表达，保留关键结论。',
      acceptanceCriteria: ['结论清晰', '不改变事实'],
    },
    {
      id: 'step-2',
      title: '调整行动项',
      target: '行动项列表',
      displayText: '调整行动项措辞',
      operation: 'replace',
      expectedChange: '让每条行动项都包含负责人或下一步。',
      acceptanceCriteria: ['动词开头', '便于扫描'],
    },
    {
      id: 'step-3',
      title: '检查语气',
      target: '全文',
      displayText: '检查语气与格式',
      operation: 'rewrite',
      expectedChange: '保持专业、克制、可执行。',
      acceptanceCriteria: ['语气一致', '格式稳定'],
    },
  ],
  risks: ['过度润色可能弱化原始语气'],
  verificationChecklist: ['确认列表层级未变化', '确认未加入新事实'],
}

const planSteps: PlanStep[] = [
  {
    index: 0,
    id: 'step-1',
    target: '项目复盘',
    displayText: '梳理复盘段落重点',
    rationale: '先把重复内容压缩，避免后续编辑扩大偏差。',
    title: '梳理段落重点',
    operation: 'rewrite',
    expectedChange: '压缩重复表达，保留关键结论。',
    status: 'completed',
  },
  {
    index: 1,
    id: 'step-2',
    target: '行动项列表',
    displayText: '调整行动项措辞',
    rationale: '让行动项更便于执行和追踪。',
    title: '调整行动项',
    operation: 'replace',
    expectedChange: '让每条行动项都包含负责人或下一步。',
    status: 'in_progress',
  },
  {
    index: 2,
    id: 'step-3',
    target: '全文',
    displayText: '检查语气与格式',
    rationale: '最后统一语气并确认 Markdown 结构稳定。',
    title: '检查语气',
    operation: 'rewrite',
    expectedChange: '保持专业、克制、可执行。',
    status: 'pending',
  },
]

function StoryStage({ children, height = 260 }: { children: React.ReactNode; height?: number }) {
  return (
    <div className="w-full max-w-[780px] rounded-xl border border-(--kb-border) bg-(--surface-container) p-4">
      <div
        className="relative overflow-hidden rounded-lg border border-(--kb-border) bg-(--surface)"
        style={{ height }}
      >
        <div className="mx-auto max-w-[520px] px-8 py-8">
          <div className="mb-4 h-5 w-48 rounded bg-(--kb-card)" />
          <div className="space-y-2">
            <div className="h-3 rounded bg-(--kb-card)" />
            <div className="h-3 w-10/12 rounded bg-(--kb-card)" />
            <div className="h-3 w-8/12 rounded bg-(--kb-card)" />
          </div>
        </div>
        {children}
      </div>
    </div>
  )
}

export const InputReady = () => {
  const [value, setValue] = useState('把这段内容改得更清楚')

  return (
    <StoryStage>
      <AiEditBarView
        inputValue={value}
        onInputChange={setValue}
        onSubmit={setValue}
        onCancel={() => undefined}
        onClose={() => undefined}
      />
    </StoryStage>
  )
}

export const SelectionReady = () => {
  const [value, setValue] = useState('')

  return (
    <StoryStage>
      <AiEditBarView
        hasSelection
        inputValue={value}
        onInputChange={setValue}
        onSubmit={setValue}
        onCancel={() => undefined}
        onClose={() => undefined}
      />
    </StoryStage>
  )
}

export const RunningWithPlan = () => {
  const [collapsed, setCollapsed] = useState(false)
  const { runningPrefix, runningLabel } = getAiEditBarRunningCopy({
    plan,
    planSteps,
    toolRunning: null,
  })

  return (
    <StoryStage height={380}>
      <AiProgressBarView
        plan={plan}
        planSteps={planSteps}
        collapsed={collapsed}
        onCollapsedChange={setCollapsed}
      />
      <AiEditBarView
        isRunning
        inputValue=""
        runningPrefix={runningPrefix}
        runningLabel={runningLabel}
        onInputChange={() => undefined}
        onSubmit={() => undefined}
        onCancel={() => undefined}
        onClose={() => undefined}
      />
    </StoryStage>
  )
}

export const ProgressStates = () => {
  const [collapsed, setCollapsed] = useState(false)
  const finishedSteps = planSteps.map((step) => ({ ...step, status: 'completed' as const }))

  return (
    <div className="grid w-full max-w-[780px] gap-4">
      <StoryStage height={380}>
        <AiProgressBarView
          plan={plan}
          planSteps={planSteps}
          collapsed={collapsed}
          onCollapsedChange={setCollapsed}
        />
      </StoryStage>
      <StoryStage height={320}>
        <AiProgressBarView
          plan={plan}
          planSteps={finishedSteps}
          collapsed={false}
          onCollapsedChange={() => undefined}
        />
      </StoryStage>
    </div>
  )
}
