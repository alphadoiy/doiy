import { useRef, useEffect, useState, useCallback } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { ArrowDown, MessageSquare, Home } from 'lucide-react'
import {
  useChatStore,
  selectCurrentChatSessionId,
  selectCurrentChatMessages,
  selectChatIsSending,
} from '../../store/useChatStore'
import { useTabStore } from '../../store/useTabStore'
import MessageList from './MessageList'
import ChatInputBar from './ChatInputBar'
import { useChatStreamBuffer } from './useChatStreamBuffer'

export default function ChatConversation() {
  useChatStreamBuffer()

  const currentSessionId = useChatStore(selectCurrentChatSessionId)
  const messages = useChatStore(selectCurrentChatMessages)
  const isSending = useChatStore(selectChatIsSending)
  const isLoadingMessages = useChatStore((s) => s.isLoadingMessages)

  const scrollRef = useRef<HTMLDivElement>(null)
  const bottomRef = useRef<HTMLDivElement>(null)
  const prevSessionIdRef = useRef<string | null>(currentSessionId)
  const isSwitchingSessionRef = useRef(false)

  const [isAtBottom, setIsAtBottom] = useState(true)
  const [userScrolledUp, setUserScrolledUp] = useState(false)
  const [suppressMountAnimation, setSuppressMountAnimation] = useState(false)

  useEffect(() => {
    if (prevSessionIdRef.current === currentSessionId) {
      return
    }

    prevSessionIdRef.current = currentSessionId
    isSwitchingSessionRef.current = true
    setUserScrolledUp(false)
    setIsAtBottom(true)
    setSuppressMountAnimation(true)
  }, [currentSessionId])

  useEffect(() => {
    if (!isSwitchingSessionRef.current || isLoadingMessages) {
      return
    }

    bottomRef.current?.scrollIntoView({ behavior: 'auto' })
    setSuppressMountAnimation(false)
    isSwitchingSessionRef.current = false
  }, [isLoadingMessages, messages])

  // Auto-scroll to bottom when new messages arrive
  useEffect(() => {
    if (!userScrolledUp && bottomRef.current) {
      bottomRef.current.scrollIntoView({ behavior: 'auto' })
    }
  }, [messages, userScrolledUp])

  // Track scroll position
  const handleScroll = useCallback(() => {
    const el = scrollRef.current
    if (!el) return

    const threshold = 80
    const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < threshold
    setIsAtBottom(atBottom)

    if (!atBottom && isSending) {
      setUserScrolledUp(true)
    } else if (atBottom) {
      setUserScrolledUp(false)
    }
  }, [isSending])

  const scrollToBottom = useCallback(() => {
    setUserScrolledUp(false)
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [])

  // Empty state — no session selected
  if (!currentSessionId) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center gap-4 text-center px-8">
        <div className="w-16 h-16 rounded-2xl bg-(--chat-sidebar-hover) flex items-center justify-center">
          <MessageSquare size={28} strokeWidth={1.4} className="text-(--outline-variant)" />
        </div>
        <div className="flex flex-col gap-1.5">
          <p className="text-[15px] font-medium text-(--on-surface)">开始新对话</p>
          <p className="text-[13px] text-(--outline-variant) max-w-[280px]">
            从左侧选择一个已有对话，或在侧栏新建会话
          </p>
        </div>
        <button
          type="button"
          className="mt-2 inline-flex items-center gap-2 rounded-lg px-4 py-2 text-[13px] font-medium text-(--on-surface) bg-(--chat-sidebar-hover) hover:bg-(--chat-sidebar-active) transition-colors duration-150 cursor-pointer"
          onClick={() => { useTabStore.getState().activateTab('tab-home') }}
        >
          <Home size={14} strokeWidth={2} />
          回到首页
        </button>
      </div>
    )
  }

  return (
    <div className="flex-1 flex flex-col min-w-0 min-h-0">
      {/* Messages area */}
      <div
        ref={scrollRef}
        className="flex-1 overflow-y-auto chat-messages-scroll"
        onScroll={handleScroll}
        style={{ scrollbarGutter: 'stable' }}
      >
        <div className="max-w-[800px] mx-auto w-full px-6 py-6 min-h-full flex flex-col">
          {isLoadingMessages ? (
            <div className="flex-1 flex items-center justify-center">
              <div className="text-[13px] text-(--outline-variant)">加载消息中…</div>
            </div>
          ) : messages.length === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center gap-3 text-center px-8">
              <MessageSquare size={32} strokeWidth={1.2} className="text-(--outline-variant) opacity-40" />
              <p className="text-[13px] text-(--outline-variant)">发送你的第一条消息开始对话</p>
            </div>
          ) : (
            <MessageList
              messages={messages}
              isSending={isSending}
              disableMountAnimation={suppressMountAnimation}
            />
          )}
          <div ref={bottomRef} className="h-1" />
        </div>
      </div>

      {/* Scroll to bottom button */}
      <AnimatePresence>
        {!isAtBottom && messages.length > 0 && (
          <motion.button
            type="button"
            className="absolute bottom-24 right-8 w-9 h-9 rounded-full border border-(--kb-border) bg-(--kb-menu-bg) backdrop-blur-sm text-(--on-surface-variant) shadow-[0_2px_8px_rgba(0,0,0,0.08)] inline-flex items-center justify-center cursor-pointer hover:text-(--on-surface) hover:shadow-[0_4px_12px_rgba(0,0,0,0.12)] transition-[color,box-shadow] duration-150 z-10"
            onClick={scrollToBottom}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 8 }}
            transition={{ duration: 0.15 }}
          >
            <ArrowDown size={16} strokeWidth={2} />
          </motion.button>
        )}
      </AnimatePresence>

      {/* Input bar */}
      <ChatInputBar />
    </div>
  )
}
