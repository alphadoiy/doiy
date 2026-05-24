import { useEffect, useMemo, useState } from 'react'
import type { ChatMessageToolPart } from '@/shared/ipc'
import ShinyText from '../ui/ShinyText/ShinyText'
import { useChatStore } from '../../store/useChatStore'
import { ToolCallCard } from './ToolCallCard'
import { ToolIcon } from './tool-icons'

export default {
  title: 'Chat/ToolCallCard',
}

const baseTool: ChatMessageToolPart = {
  type: 'tool',
  toolCallId: 'tool-1',
  toolName: 'knowledge_search',
  status: 'done',
  input: JSON.stringify({ query: '工具调用渲染', limit: 5 }, null, 2),
  output: '找到 5 条相关片段，已按相关度排序。',
  display: {
    title: '搜索知识库：工具调用渲染',
    detail: '5 条结果',
    expandable: false,
    variant: 'search',
  },
}

const tools: ChatMessageToolPart[] = [
  {
    ...baseTool,
    toolCallId: 'running',
    toolName: 'read',
    status: 'running',
    input: JSON.stringify({ path: 'src/renderer/src/components/chat/ToolCallCard.tsx', startLine: 1, endLine: 80 }, null, 2),
    output: undefined,
    display: {
      title: '读取 src/renderer/src/components/chat/ToolCallCard.tsx:1-80',
      detail: '运行中',
      expandable: false,
      variant: 'read',
    },
  },
  {
    ...baseTool,
    toolCallId: 'rg-done',
    toolName: 'rg',
    status: 'done',
    input: JSON.stringify({ pattern: 'ToolCallCard', rootPath: 'src/renderer/src' }, null, 2),
    output: JSON.stringify({ matches: [{ path: 'src/renderer/src/components/chat/MessageBubble.tsx', line: 95, content: '<ToolCallCard part={part} />' }] }, null, 2),
    display: {
      title: '搜索 ToolCallCard',
      detail: '1 处匹配',
      expandable: false,
      variant: 'search',
    },
  },
  {
    ...baseTool,
    toolCallId: 'shell-done',
    toolName: 'shell',
    status: 'done',
    input: JSON.stringify({ command: 'pnpm -s typecheck' }, null, 2),
    output: JSON.stringify({ exitCode: 0, stdout: '', stderr: '' }, null, 2),
    display: {
      title: '运行 pnpm -s typecheck',
      detail: '完成',
      expandable: true,
      variant: 'run',
    },
  },
  {
    ...baseTool,
    toolCallId: 'error',
    toolName: 'shell',
    status: 'error',
    input: 'pnpm -s typecheck',
    output: 'Command failed with exit code 2.',
    display: {
      title: '运行 pnpm -s typecheck',
      detail: '失败',
      expandable: true,
      defaultExpanded: true,
      variant: 'run',
    },
  },
]

const toolNames = [
  'read',
  'glob',
  'rg',
  'web_fetch',
  'knowledge_search',
  'knowledge_create',
  'note_read',
  'note_write',
  'shell',
  'wiki_list',
  'wiki_read',
  'wiki_write',
  'wiki_delete',
  'doc_read',
  'doc_outline',
  'doc_inspect',
  'doc_plan',
  'doc_plan_update',
  'clarify',
  'doc_locate',
  'doc_patch',
  'doc_edit',
  'doc_insert',
  'doc_append',
  'doc_rewrite',
  'doc_diff',
  'doc_verify',
]

export const States = () => (
  <div className="grid w-full max-w-[720px] gap-3">
    {tools.map((tool, index) => (
      <ToolCallCard key={tool.toolCallId} part={tool} initialExpanded={index > 0} shinyTitle shinyIcon />
    ))}
  </div>
)

export const ShinyOpenState = () => (
  <div className="grid w-full max-w-[720px] gap-3">
    <ToolCallCard
      part={{
        type: 'tool',
        toolCallId: 'shiny',
        toolName: 'doc_plan_update',
        status: 'running',
        input: JSON.stringify({ step: '1', status: 'running' }, null, 2),
        display: {
          title: '更新计划：第 1 步',
          detail: '运行中',
          expandable: true,
          variant: 'plan',
        },
      }}
      initialExpanded
      shinyTitle
      shinyIcon
    />
  </div>
)

type ApprovalStage = 'pending' | 'approved-running' | 'approved-done' | 'rejected'

const approvalInput = {
  id: 'approval-shell-1',
  reason: 'shell 属于高风险工具。执行前需要确认命令、工作目录和影响范围。',
  riskLevel: 'dangerous',
  toolCall: {
    id: 'shell-call-1',
    name: 'shell',
    arguments: {
      command: 'npm run typecheck',
      cwd: '/Users/alphadoiy/Coding/doiy',
    },
  },
} as const

function buildApprovalPart(stage: ApprovalStage): ChatMessageToolPart {
  const rejected = stage === 'rejected'
  const approved = stage === 'approved-running' || stage === 'approved-done'
  return {
    type: 'tool',
    toolCallId: approvalInput.id,
    toolName: 'approval_required',
    status: approved || rejected ? 'done' : 'running',
    input: JSON.stringify(approvalInput, null, 2),
    output: rejected
      ? '已拒绝执行工具。'
      : approved
        ? '已授权执行工具。'
        : undefined,
    approval: {
      approvalId: approvalInput.id,
      reason: approvalInput.reason,
      riskLevel: approvalInput.riskLevel,
      status: rejected ? 'rejected' : approved ? 'approved' : 'pending',
      toolCallId: approvalInput.toolCall.id,
      toolName: approvalInput.toolCall.name,
    },
    approvalSubject: {
      command: approvalInput.toolCall.arguments.command,
      cwd: approvalInput.toolCall.arguments.cwd,
    },
    display: {
      title: '等待工具授权',
      detail: rejected ? '已拒绝' : approved ? '已授权' : '等待授权',
      expandable: true,
      defaultExpanded: true,
      variant: 'run',
    },
  }
}

function buildShellPart(stage: Extract<ApprovalStage, 'approved-running' | 'approved-done'>): ChatMessageToolPart {
  const done = stage === 'approved-done'
  return {
    type: 'tool',
    toolCallId: approvalInput.toolCall.id,
    toolName: 'shell',
    status: done ? 'done' : 'running',
    input: JSON.stringify(approvalInput.toolCall.arguments, null, 2),
    output: done
      ? JSON.stringify({ exitCode: 0, stdout: 'TypeScript check passed.', stderr: '' }, null, 2)
      : undefined,
    display: {
      title: '运行 npm run typecheck',
      detail: done ? '完成' : '运行中',
      expandable: true,
      defaultExpanded: true,
      variant: 'run',
    },
  }
}

export const ApprovalResumeFlow = () => {
  const [stage, setStage] = useState<ApprovalStage>('pending')

  useEffect(() => {
    const previousApprove = useChatStore.getState().approveToolCall
    const previousReject = useChatStore.getState().rejectToolCall
    useChatStore.setState({
      approveToolCall: async () => {
        setStage('approved-running')
        window.setTimeout(() => setStage('approved-done'), 700)
        return true
      },
      rejectToolCall: async () => {
        setStage('rejected')
        return true
      },
    })
    return () => {
      useChatStore.setState({
        approveToolCall: previousApprove,
        rejectToolCall: previousReject,
      })
    }
  }, [])

  const parts = useMemo(() => {
    const next: ChatMessageToolPart[] = [buildApprovalPart(stage)]
    if (stage === 'approved-running' || stage === 'approved-done') {
      next.push(buildShellPart(stage))
    }
    return next
  }, [stage])

  return (
    <div className="grid w-full max-w-[760px] gap-3">
      <div className="rounded-lg border border-(--kb-border) bg-(--surface-container) p-3">
        <div className="text-[12px] font-semibold text-(--on-surface)">Approval / Resume</div>
        <div className="mt-1 text-[12px] leading-5 text-(--on-surface-variant)">
          这个场景模拟工具调用被暂停等待授权。点击“执行”后会继续到原始 shell 工具；点击“拒绝”后链路停止。
        </div>
        <div className="mt-3 flex items-center gap-2">
          <button
            type="button"
            className="rounded-md border border-(--kb-border) bg-transparent px-2.5 py-1 text-[12px] text-(--on-surface-variant) transition-colors hover:bg-(--kb-hover)"
            onClick={() => setStage('pending')}
          >
            重置
          </button>
          <span className="text-[11px] text-(--outline-variant)">stage: {stage}</span>
        </div>
      </div>

      {parts.map((part) => (
        <ToolCallCard key={part.toolCallId} part={part} initialExpanded shinyTitle shinyIcon />
      ))}
    </div>
  )
}

export const IconMatrix = () => (
  <div className="grid max-w-[760px] grid-cols-[repeat(auto-fit,minmax(180px,1fr))] gap-2">
    {toolNames.map((toolName) => (
      <div
        key={toolName}
        className="flex min-w-0 items-center gap-2 rounded-lg border border-(--kb-border) bg-(--kb-card) px-3 py-2 text-[12px] text-(--on-surface-variant)"
      >
        <ToolIcon toolName={toolName} status="done" size={16} shiny />
        <span className="min-w-0 flex-1 truncate">
          <ShinyText
            text={toolName}
            speed={1.8}
            delay={0.45}
            color="var(--on-surface-variant)"
            shineColor="var(--on-surface)"
            spread={110}
            pauseOnHover
            className="max-w-full truncate align-bottom"
          />
        </span>
      </div>
    ))}
  </div>
)
