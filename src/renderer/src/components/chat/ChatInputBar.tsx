import { useEffect, useRef } from 'react'
import { useShallow } from 'zustand/react/shallow'
import AgentInputComposer from '../ui/AgentInputComposer'
import {
  useChatStore,
  selectChatIsSending,
  selectChatPipelineMode,
  selectCurrentPendingChatToolApproval,
  selectWikiWritebackEnabled,
} from '../../store/useChatStore'
import ModeSelector from './ModeSelector'
import ToolApprovalPanel from './ToolApprovalPanel'
import type { RichInputSubmitPayload } from '@/shared/ipc'

interface ChatInputBarProps {
  onHeightChange?: (height: number) => void
}

export default function ChatInputBar({ onHeightChange }: ChatInputBarProps) {
  const isSending = useChatStore(selectChatIsSending)
  const pipelineMode = useChatStore(selectChatPipelineMode)
  const wikiWritebackEnabled = useChatStore(selectWikiWritebackEnabled)
  const pendingApproval = useChatStore(useShallow(selectCurrentPendingChatToolApproval))
  const sendMessage = useChatStore((s) => s.sendMessage)
  const cancelActiveStream = useChatStore((s) => s.cancelActiveStream)
  const inputDraftRequest = useChatStore((s) => s.inputDraftRequest)
  const rootRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const node = rootRef.current
    if (!node || !onHeightChange) return

    const publish = () => onHeightChange(Math.ceil(node.getBoundingClientRect().height))
    publish()

    const observer = new ResizeObserver(publish)
    observer.observe(node)
    return () => observer.disconnect()
  }, [onHeightChange])

  const handleSubmit = (payload: RichInputSubmitPayload) => {
    if (isSending) return
    void sendMessage(payload, { source: 'chat' })
  }

  const placeholder = isSending
    ? 'AI 正在回复…'
    : pipelineMode === 'wiki'
      ? wikiWritebackEnabled
        ? '询问 Wiki，回答后可写回'
        : '询问 Wiki，仅基于已有页面'
      : pipelineMode === 'knowledge'
        ? '基于知识库提问，Enter 发送'
        : '输入消息，Enter 发送'

  return (
    <div ref={rootRef} className="shrink-0 px-6 pb-5 pt-2">
      <div className="relative mx-auto flex w-full max-w-[800px] flex-col gap-2">
        <div className="pointer-events-none absolute inset-x-0 bottom-full z-30 mb-3">
          <div className="pointer-events-auto">
            <ToolApprovalPanel pendingApproval={pendingApproval} />
          </div>
        </div>
        <AgentInputComposer
          variant="chat"
          placeholder={placeholder}
          autoFocus
          isSending={isSending}
          replaceTextRequest={inputDraftRequest ?? undefined}
          onCancel={() => void cancelActiveStream()}
          onSubmit={handleSubmit}
          toolbarLeft={<ModeSelector />}
        />
      </div>
    </div>
  )
}
