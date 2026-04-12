import { useEffect } from 'react'
import { useChatStore } from '../../store/useChatStore'
import ChatSidebar from './ChatSidebar'
import ChatConversation from './ChatConversation'

export default function ChatPage() {
  const bootstrapChat = useChatStore((s) => s.bootstrapChat)

  useEffect(() => {
    void bootstrapChat()
  }, [bootstrapChat])

  return (
    <div className="w-full h-full flex min-h-0">
      <ChatSidebar />
      <ChatConversation />
    </div>
  )
}
