import { useEffect, useRef } from 'react'
import { useChatStore, selectChatIsSending } from '../../store/useChatStore'
import ChatInput from './input/ChatInput'

interface ChatInputBarProps {
  onHeightChange?: (height: number) => void
}

export default function ChatInputBar({ onHeightChange }: ChatInputBarProps) {
  const isSending = useChatStore(selectChatIsSending)
  const sendMessage = useChatStore((s) => s.sendMessage)
  const cancelActiveStream = useChatStore((s) => s.cancelActiveStream)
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

  const handleSubmit = (text: string) => {
    if (isSending) return
    void sendMessage(text, { source: 'chat' })
  }

  return (
    <div ref={rootRef} className="shrink-0 px-6 pb-5 pt-2">
      <div className="max-w-[800px] mx-auto w-full">
        <ChatInput
          variant="conversation"
          source="chat"
          isSending={isSending}
          onSubmit={handleSubmit}
          onCancel={() => void cancelActiveStream()}
        />
      </div>
    </div>
  )
}
