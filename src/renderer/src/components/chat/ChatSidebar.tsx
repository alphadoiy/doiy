import { useState, useRef, useEffect, useCallback } from 'react'
import { motion } from 'framer-motion'
import { Plus, MessageSquare, Pencil, Trash2, Check, X } from 'lucide-react'
import { useChatStore, selectChatSessions, selectCurrentChatSessionId, selectChatIsSending } from '../../store/useChatStore'
import type { ChatSession } from '@/shared/ipc'
import KnowledgeModal from '../knowledge/KnowledgeModal'

// ── Time group helpers ─────────────────────────────────────────────────────

function getTimeGroup(timestamp: number): string {
  const now = new Date()
  const date = new Date(timestamp)
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const yesterday = new Date(today.getTime() - 86400000)
  const weekAgo = new Date(today.getTime() - 7 * 86400000)

  if (date >= today) return '今天'
  if (date >= yesterday) return '昨天'
  if (date >= weekAgo) return '最近 7 天'
  return '更早'
}

function groupSessions(sessions: ChatSession[]): { label: string; items: ChatSession[] }[] {
  const groups: Record<string, ChatSession[]> = {}
  const order = ['今天', '昨天', '最近 7 天', '更早']

  for (const session of sessions) {
    const label = getTimeGroup(session.lastMessageAt)
    if (!groups[label]) groups[label] = []
    groups[label].push(session)
  }

  return order.filter((label) => groups[label]?.length).map((label) => ({ label, items: groups[label] }))
}

// ── SessionItem ────────────────────────────────────────────────────────────

function SessionItem({
  session,
  isActive,
  isStreaming,
  onRequestDelete,
}: {
  session: ChatSession
  isActive: boolean
  isStreaming: boolean
  onRequestDelete: (session: ChatSession) => void
}) {
  const [isEditing, setIsEditing] = useState(false)
  const [editTitle, setEditTitle] = useState(session.title)
  const inputRef = useRef<HTMLInputElement>(null)

  const selectSession = useChatStore((s) => s.selectSession)
  const renameSession = useChatStore((s) => s.renameSession)

  useEffect(() => {
    if (isEditing) {
      inputRef.current?.focus()
      inputRef.current?.select()
    }
  }, [isEditing])

  const handleRename = useCallback(async () => {
    const trimmed = editTitle.trim()
    if (trimmed && trimmed !== session.title) {
      await renameSession(session.id, trimmed)
    }
    setIsEditing(false)
  }, [editTitle, session.id, session.title, renameSession])


  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === 'Enter') {
        e.preventDefault()
        void handleRename()
      } else if (e.key === 'Escape') {
        setEditTitle(session.title)
        setIsEditing(false)
      }
    },
    [handleRename, session.title],
  )

  return (
    <motion.div
      className={`group relative flex items-center gap-2 px-3 py-2.5 rounded-lg cursor-pointer transition-colors duration-120 ${
        isActive
          ? 'bg-(--chat-sidebar-active) text-(--on-surface)'
          : 'text-(--on-surface-variant) hover:bg-(--chat-sidebar-hover)'
      }`}
      onClick={() => {
        if (!isEditing) void selectSession(session.id)
      }}
      whileTap={{ scale: isEditing ? 1 : 0.98 }}
    >
      {/* Streaming indicator */}
      {isStreaming && (
        <div className="absolute left-0 top-1/2 -translate-y-1/2 w-[3px] h-4 rounded-r-full bg-(--kb-accent) animate-pulse" />
      )}

      {isEditing ? (
        <div className="flex-1 flex items-center gap-1.5 min-w-0">
          <input
            ref={inputRef}
            type="text"
            value={editTitle}
            onChange={(e) => setEditTitle(e.target.value)}
            onKeyDown={handleKeyDown}
            onBlur={() => void handleRename()}
            className="flex-1 min-w-0 bg-transparent border border-(--kb-border) rounded px-1.5 py-0.5 text-[13px] text-(--on-surface) outline-none focus:border-(--kb-accent)"
          />
          <button
            type="button"
            className="shrink-0 p-0.5 rounded hover:bg-(--hover-bg) text-(--on-surface-variant)"
            onClick={(e) => {
              e.stopPropagation()
              void handleRename()
            }}
          >
            <Check size={13} strokeWidth={2} />
          </button>
          <button
            type="button"
            className="shrink-0 p-0.5 rounded hover:bg-(--hover-bg) text-(--on-surface-variant)"
            onClick={(e) => {
              e.stopPropagation()
              setEditTitle(session.title)
              setIsEditing(false)
            }}
          >
            <X size={13} strokeWidth={2} />
          </button>
        </div>
      ) : (
        <>
          <span className="flex-1 text-[13px] leading-tight truncate">{session.title}</span>

          <div className="flex items-center gap-0.5 shrink-0 opacity-0 group-hover:opacity-100 transition-opacity duration-100">
            <button
              type="button"
              className="p-1 rounded hover:bg-(--hover-bg-strong) text-(--on-surface-variant) hover:text-(--on-surface) transition-colors duration-100"
              onClick={(e) => {
                e.stopPropagation()
                setEditTitle(session.title)
                setIsEditing(true)
              }}
              aria-label="重命名"
            >
              <Pencil size={13} strokeWidth={1.8} />
            </button>
            <button
              type="button"
              className="p-1 rounded transition-colors duration-100 hover:bg-(--hover-bg-strong) text-(--on-surface-variant) hover:text-(--kb-danger-fg)"
              onClick={(e) => {
                e.stopPropagation()
                onRequestDelete(session)
              }}
              aria-label="删除"
            >
              <Trash2 size={13} strokeWidth={1.8} />
            </button>
          </div>
        </>
      )}
    </motion.div>
  )
}

// ── ChatSidebar ─────────────────────────────────────────────────────────────

export default function ChatSidebar() {
  const sessions = useChatStore(selectChatSessions)
  const currentSessionId = useChatStore(selectCurrentChatSessionId)
  const isSending = useChatStore(selectChatIsSending)
  const activeStream = useChatStore((s) => s.activeStream)
  const createSession = useChatStore((s) => s.createSession)
  const deleteSession = useChatStore((s) => s.deleteSession)

  const [pendingDeleteSession, setPendingDeleteSession] = useState<ChatSession | null>(null)
  const [isDeleting, setIsDeleting] = useState(false)

  const grouped = groupSessions(sessions)

  const handleRequestDelete = useCallback((session: ChatSession) => {
    setPendingDeleteSession(session)
  }, [])

  const handleCancelDelete = useCallback(() => {
    if (isDeleting) return
    setPendingDeleteSession(null)
  }, [isDeleting])

  const handleConfirmDelete = useCallback(async () => {
    if (!pendingDeleteSession) return

    setIsDeleting(true)
    const success = await deleteSession(pendingDeleteSession.id)
    setIsDeleting(false)

    if (success) {
      setPendingDeleteSession(null)
    }
  }, [pendingDeleteSession, deleteSession])

  return (
    <>
      <div
        className="flex flex-col h-full border-r border-(--chat-sidebar-border) bg-(--chat-sidebar-bg)"
        style={{ width: 260, minWidth: 260 }}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 pt-3 pb-2">
          <span className="text-[13px] font-semibold text-(--on-surface)">对话</span>
          <motion.button
            type="button"
            className="w-7 h-7 rounded-lg border-0 bg-transparent text-(--on-surface-variant) hover:text-(--on-surface) hover:bg-(--hover-bg) inline-flex items-center justify-center cursor-pointer transition-colors duration-120"
            onClick={() => void createSession()}
            aria-label="新建对话"
            whileHover={{ scale: 1.08 }}
            whileTap={{ scale: 0.9 }}
          >
            <Plus size={16} strokeWidth={2} />
          </motion.button>
        </div>

        {/* Session list */}
        <div className="flex-1 overflow-y-auto px-2 pb-2 chat-sidebar-scroll">
          {sessions.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-full gap-3 text-center px-4">
              <MessageSquare size={32} strokeWidth={1.2} className="text-(--outline-variant) opacity-50" />
              <p className="text-[13px] text-(--outline-variant)">还没有对话</p>
              <p className="text-[12px] text-(--outline-variant) opacity-70">
                在首页或此处发起第一个对话
              </p>
            </div>
          ) : (
            <div className="flex flex-col gap-0.5">
              {grouped.map((group) => (
                <div key={group.label}>
                  <div className="px-3 pt-3 pb-1.5 text-[11px] font-medium text-(--outline-variant) uppercase tracking-wider">
                    {group.label}
                  </div>
                  {group.items.map((session) => (
                    <SessionItem
                      key={session.id}
                      session={session}
                      isActive={session.id === currentSessionId}
                      isStreaming={isSending && activeStream?.sessionId === session.id}
                      onRequestDelete={handleRequestDelete}
                    />
                  ))}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <KnowledgeModal
        open={Boolean(pendingDeleteSession)}
        title="删除对话"
        description={pendingDeleteSession ? `确定删除「${pendingDeleteSession.title}」吗？删除后无法恢复。` : '确认删除当前对话。'}
        confirmText="删除"
        confirmVariant="danger"
        confirmLoading={isDeleting}
        onConfirm={() => {
          void handleConfirmDelete()
        }}
        onCancel={handleCancelDelete}
      />
    </>
  )
}

