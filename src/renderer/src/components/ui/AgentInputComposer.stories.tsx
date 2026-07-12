import { useEffect, useState } from 'react'
import * as Tooltip from '@radix-ui/react-tooltip'
import AgentInputComposer from './AgentInputComposer'
import { useSkillStore } from '../../store/useSkillStore'
import type { RichInputSubmitPayload, SkillSummary } from '@/shared/ipc'

export default {
  title: 'UI/AgentInputComposer',
}

const mockSkills: SkillSummary[] = [
  {
    slug: 'knowledge-answer',
    name: 'Knowledge Answer',
    description: '基于本地知识库回答，并保留引用溯源。',
    enabled: true,
    path: '.doiy/skills/knowledge-answer',
    fileCount: 1,
    createdAt: 0,
    updatedAt: 0,
  },
  {
    slug: 'paper-reading',
    name: 'Paper Reading',
    description: '阅读论文、报告、长 PDF，提取论点、方法与限制。',
    enabled: true,
    path: '.doiy/skills/paper-reading',
    fileCount: 1,
    createdAt: 0,
    updatedAt: 0,
  },
  {
    slug: 'privacy-local-first',
    name: 'Privacy Local First',
    description: '敏感内容优先本地模型和本地知识，不外发。',
    enabled: true,
    path: '.doiy/skills/privacy-local-first',
    fileCount: 1,
    createdAt: 0,
    updatedAt: 0,
  },
]

function useMockSkills() {
  useEffect(() => {
    useSkillStore.setState({ skills: mockSkills })
  }, [])
}

function PreviewFrame({ children, title }: { children: React.ReactNode; title: string }) {
  return (
    <section className="grid gap-2">
      <div className="text-[12px] font-semibold text-[var(--on-surface)]">{title}</div>
      <div className="rounded-lg border border-[var(--kb-border)] bg-[var(--surface-container)] p-5">
        {children}
      </div>
    </section>
  )
}

function SubmitEcho({ payload }: { payload: RichInputSubmitPayload | null }) {
  if (!payload) return null
  return (
    <pre className="doiy-scrollbar mt-3 max-h-40 overflow-auto rounded-md border border-[var(--kb-border)] bg-[var(--kb-card)] p-3 text-[11px] leading-5 text-[var(--on-surface-variant)]">
      {JSON.stringify(payload, null, 2)}
    </pre>
  )
}

export const Variants = () => {
  const [lastPayload, setLastPayload] = useState<RichInputSubmitPayload | null>(null)
  useMockSkills()

  return (
    <Tooltip.Provider>
      <div className="grid w-full max-w-[980px] gap-5">
        <PreviewFrame title="Home variant">
          <div className="mx-auto flex max-w-[760px] justify-center">
            <AgentInputComposer
              variant="home"
              placeholder="有问题尽管问 DOIY，输入 / 选择 Skill"
              onSubmit={setLastPayload}
            />
          </div>
        </PreviewFrame>

        <PreviewFrame title="Chat variant">
          <div className="mx-auto max-w-[800px]">
            <AgentInputComposer
              variant="chat"
              placeholder="输入消息，Enter 发送"
              onSubmit={setLastPayload}
            />
          </div>
        </PreviewFrame>

        <PreviewFrame title="Compact variant">
          <AgentInputComposer
            variant="compact"
            placeholder="基于当前文件夹提问"
            className="rounded-xl"
            onSubmit={setLastPayload}
          />
        </PreviewFrame>

        <SubmitEcho payload={lastPayload} />
      </div>
    </Tooltip.Provider>
  )
}

export const ThinkingAndSkills = () => {
  const [lastPayload, setLastPayload] = useState<RichInputSubmitPayload | null>(null)
  useMockSkills()

  return (
    <Tooltip.Provider>
      <div className="grid w-full max-w-[760px] gap-3">
        <div className="rounded-lg border border-[var(--kb-border)] bg-[var(--surface-container)] p-4">
          <AgentInputComposer
            variant="home"
            placeholder="点击 Thinking 切换状态，输入 / 查看 Skill 候选"
            autoFocus
            onSubmit={setLastPayload}
          />
        </div>
        <div className="text-[12px] leading-5 text-[var(--on-surface-variant)]">
          Hover Thinking 查看提示；输入 <span className="font-mono text-[var(--on-surface)]">/</span> 可以预览 Skill 下拉菜单。
        </div>
        <SubmitEcho payload={lastPayload} />
      </div>
    </Tooltip.Provider>
  )
}
