import { useEffect, useRef } from 'react'
import AgentInputComposer from '../ui/AgentInputComposer'
import { useChatStore, selectChatIsSending } from '../../store/useChatStore'
import ModeSelector from './ModeSelector'
import type { RichInputSubmitPayload } from '@/shared/ipc'

interface ChatInputBarProps {
  onHeightChange?: (height: number) => void
}

export default function ChatInputBar({ onHeightChange }: ChatInputBarProps) {
  const isSending = useChatStore(selectChatIsSending)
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

  return (
    <div ref={rootRef} className="shrink-0 px-6 pb-5 pt-2">
      <div className="max-w-[800px] mx-auto w-full">
        <AgentInputComposer
          variant="chat"
          placeholder={isSending ? 'AI 正在回复…' : '输入消息，Enter 发送'}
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
