import { useRef, useEffect, useState, useCallback, useMemo } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { ArrowDown, MessageSquare, Home } from 'lucide-react'
import type { VListHandle } from 'virtua'
import { useShallow } from 'zustand/react/shallow'
import {
  useChatStore,
  selectCurrentChatSessionId,
  selectCurrentChatMessageIds,
  selectCurrentMessagesUpdatedAt,
  selectChatIsSending,
} from '../../store/useChatStore'
import { useTabStore } from '../../store/useTabStore'
import MessageList from './MessageList'
import ChatInputBar from './ChatInputBar'
import { useChatStreamBuffer } from './useChatStreamBuffer'

type ChatScrollSnapshot = {
  atBottom: boolean
  offset: number
}

const SCROLL_BOTTOM_THRESHOLD = 80
const SCROLL_END_DELAY_MS = 160
const USER_SCROLL_INTENT_TTL_MS = 700
const MIN_BOTTOM_SPACER = 8
const chatScrollSnapshots = new Map<string, ChatScrollSnapshot>()

export default function ChatConversation() {
  useChatStreamBuffer()

  const currentSessionId = useChatStore(selectCurrentChatSessionId)
  const messageIds = useChatStore(useShallow(selectCurrentChatMessageIds))
  const messagesUpdatedAt = useChatStore(selectCurrentMessagesUpdatedAt)
  const isSending = useChatStore(selectChatIsSending)
  const isLoadingMessages = useChatStore((s) => s.isLoadingMessages)
  const activeStream = useChatStore((s) => s.activeStream)

  const scrollRef = useRef<HTMLDivElement>(null)
  const conversationRef = useRef<HTMLDivElement>(null)
  const bottomRef = useRef<HTMLDivElement>(null)
  const virtualRef = useRef<VListHandle>(null)
  const prevSessionIdRef = useRef<string | null>(currentSessionId)
  const isSwitchingSessionRef = useRef(false)
  const restoringScrollRef = useRef(false)
  const scrollEndTimerRef = useRef<number | null>(null)
  const userScrollIntentAtRef = useRef(0)
  const atBottomRef = useRef(true)
  const inputHeightRef = useRef(0)

  const [isAtBottom, setIsAtBottom] = useState(true)
  const [isScrolling, setIsScrolling] = useState(false)
  const [userScrollIntentAt, setUserScrollIntentAt] = useState(0)
  const [inputHeight, setInputHeight] = useState(0)
  const [streamingBottomSpacer, setStreamingBottomSpacer] = useState(MIN_BOTTOM_SPACER)
  const [suppressMountAnimation, setSuppressMountAnimation] = useState(false)
  const [selectionMessageId, setSelectionMessageId] = useState<string | null>(null)
  const useVirtualList = messageIds.length > 80
  const keepMountedMessageIds = useMemo(
    () => {
      const ids = new Set<string>()
      if (activeStream?.sessionId === currentSessionId) ids.add(activeStream.messageId)
      if (selectionMessageId) ids.add(selectionMessageId)
      return ids.size > 0 ? Array.from(ids) : undefined
    },
    [activeStream, currentSessionId, selectionMessageId],
  )
  const bottomPadding = Math.max(MIN_BOTTOM_SPACER, inputHeight + 12, streamingBottomSpacer)

  const setAtBottomState = useCallback((value: boolean) => {
    atBottomRef.current = value
    setIsAtBottom((current) => current === value ? current : value)
  }, [])

  const markUserScrollIntent = useCallback(() => {
    const now = Date.now()
    userScrollIntentAtRef.current = now
    setUserScrollIntentAt(now)
  }, [])

  const saveScrollSnapshot = useCallback((sessionId = currentSessionId) => {
    if (!sessionId || restoringScrollRef.current) return

    if (useVirtualList) {
      const ref = virtualRef.current
      if (!ref) return
      chatScrollSnapshots.set(sessionId, {
        atBottom: atBottomRef.current,
        offset: ref.scrollOffset,
      })
      return
    }

    const el = scrollRef.current
    if (!el) return
    chatScrollSnapshots.set(sessionId, {
      atBottom: atBottomRef.current,
      offset: el.scrollTop,
    })
  }, [currentSessionId, useVirtualList])

  const scrollToBottomImmediate = useCallback(() => {
    if (useVirtualList) {
      if (messageIds.length > 0) {
        virtualRef.current?.scrollToIndex(messageIds.length, { align: 'end' })
      }
      setAtBottomState(true)
      return
    }

    bottomRef.current?.scrollIntoView({ behavior: 'auto' })
    setAtBottomState(true)
  }, [messageIds.length, setAtBottomState, useVirtualList])

  const restoreScrollSnapshot = useCallback(() => {
    if (!currentSessionId) return

    restoringScrollRef.current = true
    const snapshot = chatScrollSnapshots.get(currentSessionId)
    if (!snapshot || snapshot.atBottom) {
      scrollToBottomImmediate()
    } else if (useVirtualList) {
      virtualRef.current?.scrollTo(snapshot.offset)
      setAtBottomState(false)
    } else if (scrollRef.current) {
      scrollRef.current.scrollTop = snapshot.offset
      setAtBottomState(false)
    }

    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        restoringScrollRef.current = false
      })
    })
  }, [currentSessionId, scrollToBottomImmediate, setAtBottomState, useVirtualList])

  useEffect(() => {
    const handleSelectionChange = () => {
      const selection = window.getSelection()
      if (!selection || selection.isCollapsed) {
        setSelectionMessageId(null)
        return
      }

      const anchor = selection.anchorNode
      const node = anchor?.nodeType === Node.ELEMENT_NODE ? anchor as Element : anchor?.parentElement
      if (!node || !conversationRef.current?.contains(node)) {
        setSelectionMessageId((current) => current === null ? current : null)
        return
      }

      const messageNode = node?.closest('[data-chat-message-id]')
      const messageId = messageNode?.getAttribute('data-chat-message-id') ?? null
      setSelectionMessageId((current) => current === messageId ? current : messageId)
    }

    document.addEventListener('selectionchange', handleSelectionChange)
    return () => document.removeEventListener('selectionchange', handleSelectionChange)
  }, [])

  useEffect(() => {
    const previousSessionId = prevSessionIdRef.current
    if (previousSessionId === currentSessionId) {
      return
    }

    saveScrollSnapshot(previousSessionId)
    prevSessionIdRef.current = currentSessionId
    isSwitchingSessionRef.current = true
    userScrollIntentAtRef.current = 0
    setUserScrollIntentAt(0)
    setAtBottomState(true)
    setSuppressMountAnimation(true)
  }, [currentSessionId, saveScrollSnapshot, setAtBottomState])

  useEffect(() => {
    if (!isSwitchingSessionRef.current || isLoadingMessages) {
      return
    }

    restoreScrollSnapshot()
    setSuppressMountAnimation(false)
    isSwitchingSessionRef.current = false
  }, [isLoadingMessages, messageIds.length, restoreScrollSnapshot])

  // Auto-scroll to bottom when new messages arrive
  useEffect(() => {
    const hasRecentUserIntent = Date.now() - userScrollIntentAt <= USER_SCROLL_INTENT_TTL_MS
    if (!isSending || !atBottomRef.current || (isScrolling && hasRecentUserIntent)) return
    scrollToBottomImmediate()
  }, [isScrolling, isSending, messagesUpdatedAt, messageIds.length, scrollToBottomImmediate, userScrollIntentAt])

  useEffect(() => {
    if (isSending) {
      setStreamingBottomSpacer((current) => Math.max(current, inputHeightRef.current + 12, MIN_BOTTOM_SPACER))
      return
    }

    setStreamingBottomSpacer(MIN_BOTTOM_SPACER)
  }, [isSending])

  useEffect(() => {
    return () => {
      saveScrollSnapshot()
      if (scrollEndTimerRef.current !== null) window.clearTimeout(scrollEndTimerRef.current)
    }
  }, [saveScrollSnapshot])

  // Track scroll position
  const handleScroll = useCallback(() => {
    const el = scrollRef.current
    if (!el) return

    const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < SCROLL_BOTTOM_THRESHOLD
    setAtBottomState(atBottom)
    setIsScrolling(true)
    saveScrollSnapshot()

    if (scrollEndTimerRef.current !== null) window.clearTimeout(scrollEndTimerRef.current)
    scrollEndTimerRef.current = window.setTimeout(() => {
      setIsScrolling(false)
      saveScrollSnapshot()
    }, SCROLL_END_DELAY_MS)
  }, [saveScrollSnapshot, setAtBottomState])

  const handleVirtualScroll = useCallback((offset: number) => {
    const ref = virtualRef.current
    if (!ref) return

    const atBottom = ref.scrollSize - offset - ref.viewportSize < SCROLL_BOTTOM_THRESHOLD
    setAtBottomState(atBottom)
    setIsScrolling(true)
    saveScrollSnapshot()

    if (scrollEndTimerRef.current !== null) window.clearTimeout(scrollEndTimerRef.current)
    scrollEndTimerRef.current = window.setTimeout(() => {
      setIsScrolling(false)
      saveScrollSnapshot()
    }, SCROLL_END_DELAY_MS)
  }, [saveScrollSnapshot, setAtBottomState])

  const handleScrollEnd = useCallback(() => {
    setIsScrolling(false)
    saveScrollSnapshot()
  }, [saveScrollSnapshot])

  const scrollToBottom = useCallback(() => {
    userScrollIntentAtRef.current = 0
    setUserScrollIntentAt(0)
    setAtBottomState(true)
    if (useVirtualList) {
      if (messageIds.length > 0) {
        virtualRef.current?.scrollToIndex(messageIds.length, { align: 'end', smooth: true })
      }
      return
    }

    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messageIds.length, setAtBottomState, useVirtualList])

  const handleInputHeightChange = useCallback((height: number) => {
    inputHeightRef.current = height
    setInputHeight((current) => current === height ? current : height)
    if (isSending) {
      setStreamingBottomSpacer((current) => Math.max(current, height + 12, MIN_BOTTOM_SPACER))
    }
  }, [isSending])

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
    <div ref={conversationRef} className="flex-1 flex flex-col min-w-0 min-h-0">
      {/* Messages area */}
      {isLoadingMessages ? (
        <div className="flex-1 overflow-y-auto chat-messages-scroll" style={{ scrollbarGutter: 'stable' }}>
          <div className="max-w-[800px] mx-auto w-full px-6 py-6 min-h-full flex flex-col">
            <div className="flex-1 flex items-center justify-center">
              <div className="text-[13px] text-(--outline-variant)">加载消息中…</div>
            </div>
          </div>
        </div>
      ) : messageIds.length === 0 ? (
        <div className="flex-1 overflow-y-auto chat-messages-scroll" style={{ scrollbarGutter: 'stable' }}>
          <div className="max-w-[800px] mx-auto w-full px-6 py-6 min-h-full flex flex-col">
            <div className="flex-1 flex flex-col items-center justify-center gap-3 text-center px-8">
              <MessageSquare size={32} strokeWidth={1.2} className="text-(--outline-variant) opacity-40" />
              <p className="text-[13px] text-(--outline-variant)">发送你的第一条消息开始对话</p>
            </div>
          </div>
        </div>
      ) : useVirtualList ? (
        <div className="flex-1 min-h-0">
          <div
            className="max-w-[800px] mx-auto w-full h-full box-border px-6 py-6"
            onWheel={markUserScrollIntent}
            onTouchStart={markUserScrollIntent}
          >
            <MessageList
              sessionId={currentSessionId}
              messageIds={messageIds}
              bottomPadding={bottomPadding}
              virtualized
              virtualRef={virtualRef}
              keepMountedMessageIds={keepMountedMessageIds}
              onVirtualScroll={handleVirtualScroll}
              onVirtualScrollEnd={handleScrollEnd}
              disableMountAnimation={suppressMountAnimation}
            />
          </div>
        </div>
      ) : (
        <div
          ref={scrollRef}
          className="flex-1 overflow-y-auto chat-messages-scroll"
          onScroll={handleScroll}
          onWheel={markUserScrollIntent}
          onTouchStart={markUserScrollIntent}
          style={{ scrollbarGutter: 'stable' }}
        >
          <div className="max-w-[800px] mx-auto w-full px-6 py-6 min-h-full flex flex-col">
            <MessageList
              sessionId={currentSessionId}
              messageIds={messageIds}
              bottomPadding={bottomPadding}
              disableMountAnimation={suppressMountAnimation}
            />
            <div ref={bottomRef} className="h-1" />
          </div>
        </div>
      )}

      {/* Scroll to bottom button */}
      <AnimatePresence>
        {!isAtBottom && messageIds.length > 0 && (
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
      <ChatInputBar onHeightChange={handleInputHeightChange} />
    </div>
  )
}
