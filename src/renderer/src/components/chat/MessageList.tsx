import type { ChatMessage } from '@/shared/ipc'
import MessageBubble from './MessageBubble'

interface MessageListProps {
  messages: ChatMessage[]
  isSending: boolean
}

export default function MessageList({ messages, isSending }: MessageListProps) {
  return (
    <div className="flex flex-col gap-5">
      {messages.map((message, index) => {
        const isLast = index === messages.length - 1
        const isStreamingMessage = isSending && isLast && message.role === 'assistant'

        return (
          <MessageBubble
            key={message.id}
            message={message}
            isStreaming={isStreamingMessage}
          />
        )
      })}
    </div>
  )
}
