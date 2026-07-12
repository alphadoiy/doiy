import { memo, useMemo, type Ref } from 'react'
import { VList } from 'virtua'
import type { VListHandle } from 'virtua'
import MessageBubble, { AssistantPendingLoader } from './MessageBubble'
import {
  selectChatMessageById,
  selectIsChatMessageStreaming,
  useChatStore,
} from '../../store/useChatStore'

interface MessageListProps {
  sessionId: string
  messageIds: string[]
  bottomPadding?: number
  virtualized?: boolean
  virtualRef?: Ref<VListHandle>
  keepMountedMessageIds?: string[]
  onVirtualScroll?: (offset: number) => void
  onVirtualScrollEnd?: () => void
  disableMountAnimation?: boolean
  showPendingStreamLoader?: boolean
}

interface MessageItemProps {
  sessionId: string
  messageId: string
  disableMountAnimation?: boolean
}

const MessageItem = memo(function MessageItem({
  sessionId,
  messageId,
  disableMountAnimation = false,
}: MessageItemProps) {
  const message = useChatStore(selectChatMessageById(sessionId, messageId))
  const isStreaming = useChatStore(selectIsChatMessageStreaming(messageId))

  if (!message) return null

  return (
    <div data-chat-message-id={messageId}>
      <MessageBubble
        message={message}
        isStreaming={isStreaming}
        shouldAnimateMount={!disableMountAnimation || isStreaming}
      />
    </div>
  )
})

export default function MessageList({
  sessionId,
  messageIds,
  bottomPadding = 0,
  virtualized = false,
  virtualRef,
  keepMountedMessageIds,
  onVirtualScroll,
  onVirtualScrollEnd,
  disableMountAnimation = false,
  showPendingStreamLoader = false,
}: MessageListProps) {
  const keepMounted = useMemo(() => {
    if (!keepMountedMessageIds?.length) return undefined

    const keep = new Set(keepMountedMessageIds)
    const indices: number[] = []
    messageIds.forEach((messageId, index) => {
      if (keep.has(messageId)) indices.push(index)
    })
    return indices
  }, [keepMountedMessageIds, messageIds])

  const data = useMemo(() => {
    const items = showPendingStreamLoader
      ? [...messageIds, '__chat-pending-stream-loader__']
      : messageIds
    return bottomPadding > 0 ? [...items, '__chat-bottom-spacer__'] : items
  }, [bottomPadding, messageIds, showPendingStreamLoader])

  if (virtualized) {
    return (
      <VList
        ref={virtualRef}
        className="chat-messages-scroll doiy-scrollbar-stable"
        style={{ height: '100%' }}
        data={data}
        bufferSize={typeof window !== 'undefined' ? Math.max(800, Math.round(window.innerHeight * 1.5)) : 800}
        itemSize={96}
        keepMounted={keepMounted}
        onScroll={onVirtualScroll}
        onScrollEnd={onVirtualScrollEnd}
      >
        {(messageId) => {
          if (messageId === '__chat-bottom-spacer__') {
            return <div style={{ height: bottomPadding }} />
          }

          if (messageId === '__chat-pending-stream-loader__') {
            return (
              <div className="pb-5">
                <AssistantPendingLoader shouldAnimateMount={!disableMountAnimation} />
              </div>
            )
          }

          return (
            <div className="pb-5">
              <MessageItem
                sessionId={sessionId}
                messageId={messageId}
                disableMountAnimation={disableMountAnimation}
              />
            </div>
          )
        }}
      </VList>
    )
  }

  return (
    <div className="flex flex-col gap-5" style={{ paddingBottom: bottomPadding }}>
      {messageIds.map((messageId) => (
        <MessageItem
          key={messageId}
          sessionId={sessionId}
          messageId={messageId}
          disableMountAnimation={disableMountAnimation}
        />
      ))}
      {showPendingStreamLoader && (
        <AssistantPendingLoader shouldAnimateMount={!disableMountAnimation} />
      )}
    </div>
  )
}
