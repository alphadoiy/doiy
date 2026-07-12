import { useEffect, useState } from 'react'
import {
  type PendingChatToolApproval,
  useChatStore,
} from '../../store/useChatStore'
import ToolApprovalPanel from './ToolApprovalPanel'

export default {
  title: 'Chat/ToolApprovalPanel',
}

const noteWriteApproval: PendingChatToolApproval = {
  approval: {
    approvalId: 'approval-note-write-story',
    kind: 'tool-call',
    reason: 'note_write 会写入笔记，需要确认内容是否符合预期。',
    riskLevel: 'review',
    status: 'pending',
    toolCallId: 'tool-note-write-story',
    toolName: 'note_write',
  },
  inputPreview: JSON.stringify(
    {
      title: 'SSR 水合 (Hydration) 详解',
      content: `# SSR 水合 (Hydration) 详解

## 什么是 SSR?

服务端渲染 (Server-Side Rendering, SSR) 是指在服务器端生成完整的 HTML 页面，然后发送给客户端。这样可以：

- 提升首屏加载速度
- 改善 SEO
- 提供更好的用户感知性能

## Hydration 做了什么?

客户端 JavaScript 会接管这些已经存在的 HTML，并绑定事件与状态，让页面从静态内容变成可交互应用。`,
    },
    null,
    2,
  ),
  messageId: 'message-approval-story',
  toolCallId: 'tool-note-write-story',
}

const shellApproval: PendingChatToolApproval = {
  approval: {
    approvalId: 'approval-shell-story',
    kind: 'tool-call',
    reason: 'shell 属于高风险工具。执行前需要确认命令、工作目录和影响范围。',
    riskLevel: 'dangerous',
    status: 'pending',
    toolCallId: 'tool-shell-story',
    toolName: 'shell',
  },
  inputPreview: JSON.stringify(
    {
      command: 'pnpm -s typecheck --pretty false --project tsconfig.json --noErrorTruncation && pnpm -s lint --max-warnings 0 && pnpm -s ui:build',
      cwd: '/Users/alphadoiy/Coding/doiy-pi-event-migration',
      envProfile: 'default',
    },
    null,
    2,
  ),
  messageId: 'message-shell-approval-story',
  toolCallId: 'tool-shell-story',
}

function ApprovalPanelHarness({ initialApproval }: { initialApproval: PendingChatToolApproval }) {
  const [pendingApproval, setPendingApproval] = useState<PendingChatToolApproval | null>(initialApproval)

  useEffect(() => {
    setPendingApproval(initialApproval)
  }, [initialApproval])

  useEffect(() => {
    const previousApprove = useChatStore.getState().approveToolCall
    const previousReject = useChatStore.getState().rejectToolCall
    useChatStore.setState({
      approveToolCall: async () => {
        setPendingApproval(null)
        return true
      },
      rejectToolCall: async () => {
        setPendingApproval(null)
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

  return (
    <div className="grid min-h-[620px] w-full place-items-end bg-[var(--surface-container)] p-6">
      <div className="w-full max-w-[860px]">
        <div className="mb-3">
          <ToolApprovalPanel pendingApproval={pendingApproval} />
        </div>
        {!pendingApproval ? (
          <button
            type="button"
            onClick={() => setPendingApproval(initialApproval)}
            className="mb-3 h-8 rounded-lg border border-[var(--kb-border)] bg-[var(--kb-card)] px-3 text-[12px] font-medium text-[var(--on-surface)] transition-colors hover:bg-[var(--kb-hover)]"
          >
            重置审核
          </button>
        ) : null}
        <div className="flex min-h-28 flex-col justify-between rounded-xl border border-[var(--chat-input-border)] bg-[var(--chat-input-bg)] p-4 backdrop-blur-xl">
          <div className="text-[14px] font-medium text-[var(--outline-variant)]">输入消息，Enter 发送</div>
          <div className="flex items-center justify-between">
            <span className="rounded-full border border-[var(--kb-border)] px-3 py-1.5 text-[12px] text-[var(--on-surface-variant)]">
              默认模式
            </span>
            <span className="grid size-9 place-items-center rounded-xl bg-[var(--on-surface)] text-[var(--surface)]">
              ■
            </span>
          </div>
        </div>
      </div>
    </div>
  )
}

export const NoteWriteReview = () => (
  <ApprovalPanelHarness initialApproval={noteWriteApproval} />
)

export const ShellReview = () => (
  <ApprovalPanelHarness initialApproval={shellApproval} />
)
