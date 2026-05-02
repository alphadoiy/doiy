import { useState, useCallback, useMemo, memo } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import {
  User,
  Bot,
  Copy,
  Check,
  ChevronDown,
  ChevronRight,
  AlertCircle,
  Wrench,
  FileText,
  FolderSearch,
  Search,
  Globe,
  RotateCcw,
  Quote,
  Calendar,
  TerminalSquare,
} from 'lucide-react'
import ReactMarkdown from 'react-markdown'
import type {
  ChatMessage,
  ChatMessagePart,
  ChatMessageTextPart,
  ChatMessageThinkingPart,
  ChatMessageToolPart,
  ChatMessageCitationPart,
  ChatMessageErrorPart,
} from '@/shared/ipc'
import { createChatMarkdownComponents } from './chat-markdown'
import { wikiRemarkPlugins } from '../markdown/wiki-links'
import { useChatStore } from '../../store/useChatStore'
import { useDocumentViewerStore } from '../../store/useDocumentViewerStore'
import { useTabStore } from '../../store/useTabStore'
import HypotrochoidLoader from '../ui/HypotrochoidLoader'

// ── Part Renderers ──────────────────────────────────────────────────────────

function TextPartView({
  part,
  isStreaming,
  markdownComponents,
}: {
  part: ChatMessageTextPart
  isStreaming: boolean
  markdownComponents: ReturnType<typeof createChatMarkdownComponents>
}) {
  if (!part.text && isStreaming) {
    return null
  }

  return (
    <div className="text-[14px] leading-7">
      <ReactMarkdown remarkPlugins={wikiRemarkPlugins} components={markdownComponents}>
        {part.text}
      </ReactMarkdown>
    </div>
  )
}

function ThinkingPartView({ part }: { part: ChatMessageThinkingPart }) {
  const [expanded, setExpanded] = useState(false)

  if (!part.text) return null

  return (
    <div className="rounded-lg border border-(--chat-thinking-border) bg-(--chat-thinking-bg) overflow-hidden">
      <button
        type="button"
        className="w-full flex items-center gap-2 px-3 py-2 text-[12px] font-medium text-(--on-surface-variant) hover:bg-(--hover-bg) transition-colors duration-100 cursor-pointer border-0 bg-transparent text-left"
        onClick={() => setExpanded(!expanded)}
      >
        {expanded ? (
          <ChevronDown size={13} strokeWidth={2} />
        ) : (
          <ChevronRight size={13} strokeWidth={2} />
        )}
        <span>思考过程</span>
      </button>
      <AnimatePresence>
        {expanded && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="overflow-hidden"
          >
            <div className="px-3 pb-3 text-[13px] leading-6 text-(--on-surface-variant) whitespace-pre-wrap border-t border-(--chat-thinking-border)">
              {part.text}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

function ToolPartView({ part }: { part: ChatMessageToolPart }) {
  const [expanded, setExpanded] = useState(false)
  const toolName = part.toolName.toLowerCase()
  const ToolIcon = toolName.includes('calendar')
    ? Calendar
    : toolName.includes('read')
      ? FileText
      : toolName.includes('glob')
        ? FolderSearch
        : toolName.includes('rg') || toolName.includes('search')
          ? Search
          : toolName.includes('web') || toolName.includes('fetch')
            ? Globe
            : toolName.includes('bash') || toolName.includes('shell') || toolName.includes('command')
              ? TerminalSquare
              : Wrench

  return (
    <div className="rounded-lg border border-(--chat-tool-border) bg-(--chat-tool-bg) overflow-hidden">
      <button
        type="button"
        className="w-full flex items-center gap-2 px-3 py-2 text-[12px] font-medium text-(--on-surface-variant) hover:bg-(--hover-bg) transition-colors duration-100 cursor-pointer border-0 bg-transparent text-left"
        onClick={() => setExpanded(!expanded)}
      >
        <ToolIcon size={13} strokeWidth={2} />
        <span className="flex-1">{part.toolName}</span>
        {part.status === 'running' && (
          <span className="inline-flex items-center gap-1 text-[11px] text-(--outline-variant)">
            <HypotrochoidLoader size={11} className="!gap-0 text-(--kb-accent)" />
            运行中…
          </span>
        )}
        {part.status === 'done' && <span className="text-[11px] text-emerald-600 dark:text-emerald-400">完成</span>}
        {part.status === 'error' && (
          <span className="inline-flex items-center gap-1 text-[11px] text-(--kb-danger-fg)">
            <AlertCircle size={11} strokeWidth={2} />
            失败
          </span>
        )}
        {expanded ? (
          <ChevronDown size={12} strokeWidth={2} />
        ) : (
          <ChevronRight size={12} strokeWidth={2} />
        )}
      </button>
      <AnimatePresence>
        {expanded && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="overflow-hidden"
          >
            <div className="border-t border-(--chat-tool-border) px-3 py-2 space-y-2">
              {part.input && (
                <div>
                  <div className="text-[11px] font-medium text-(--outline-variant) mb-1">输入</div>
                  <pre className="text-[12px] text-(--on-surface-variant) bg-(--kb-card) rounded p-2 overflow-x-auto whitespace-pre-wrap m-0 font-mono">
                    {part.input}
                  </pre>
                </div>
              )}
              {part.output && (
                <div>
                  <div className="text-[11px] font-medium text-(--outline-variant) mb-1">输出</div>
                  <pre className="text-[12px] text-(--on-surface-variant) bg-(--kb-card) rounded p-2 overflow-x-auto whitespace-pre-wrap m-0 font-mono">
                    {part.output}
                  </pre>
                </div>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

function CitationPartView({
  part,
  onOpen,
}: {
  part: ChatMessageCitationPart
  onOpen: (part: ChatMessageCitationPart) => void
}) {
  const clickable = Boolean(part.documentId || part.url)
  return (
    <button
      type="button"
      disabled={!clickable}
      onClick={() => onOpen(part)}
      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-(--kb-card) border border-(--kb-border) text-[12px] transition-colors duration-100 ${
        clickable
          ? 'text-(--kb-accent) cursor-pointer hover:bg-(--kb-hover)'
          : 'text-(--outline-variant) cursor-default opacity-70'
      }`}
    >
      <Quote size={11} strokeWidth={2} />
      <span>{part.title}</span>
    </button>
  )
}

function ErrorPartView({ part }: { part: ChatMessageErrorPart }) {
  return (
    <div className="flex items-start gap-2 rounded-lg border border-(--chat-error-border) bg-(--chat-error-bg) px-3 py-2.5">
      <AlertCircle size={15} strokeWidth={2} className="text-(--kb-danger-fg) shrink-0 mt-0.5" />
      <span className="text-[13px] text-(--kb-danger-fg) leading-5">{part.message}</span>
    </div>
  )
}

// ── Part Dispatcher ──────────────────────────────────────────────────────────

function PartRenderer({
  part,
  isLastTextPart,
  isStreaming,
  onOpenCitation,
  markdownComponents,
}: {
  part: ChatMessagePart
  isLastTextPart: boolean
  isStreaming: boolean
  onOpenCitation: (part: ChatMessageCitationPart) => void
  markdownComponents: ReturnType<typeof createChatMarkdownComponents>
}) {
  switch (part.type) {
    case 'text':
      return <TextPartView part={part} isStreaming={isStreaming && isLastTextPart} markdownComponents={markdownComponents} />
    case 'thinking':
      return <ThinkingPartView part={part} />
    case 'tool':
      return <ToolPartView part={part} />
    case 'citation':
      return <CitationPartView part={part} onOpen={onOpenCitation} />
    case 'error':
      return <ErrorPartView part={part} />
    default:
      return null
  }
}

// ── MessageBubble ────────────────────────────────────────────────────────────

interface MessageBubbleProps {
  message: ChatMessage
  isStreaming: boolean
  shouldAnimateMount?: boolean
}

export default memo(function MessageBubble({ message, isStreaming, shouldAnimateMount = true }: MessageBubbleProps) {
  const [copied, setCopied] = useState(false)
  const retryLastAssistantMessage = useChatStore((s) => s.retryLastAssistantMessage)
  const openDocumentInTab = useTabStore((s) => s.openDocumentInTab)
  const openWebLinkInTab = useTabStore((s) => s.openWebLinkInTab)
  const openWikiFilePreviewTab = useTabStore((s) => s.openWikiFilePreviewTab)
  const jumpToCitation = useDocumentViewerStore((s) => s.jumpToCitation)

  const isUser = message.role === 'user'
  const isAssistant = message.role === 'assistant'
  const hasError = message.status === 'error'
  const lastTextPartIndex = message.parts.reduce(
    (lastIdx, part, idx) => (part.type === 'text' ? idx : lastIdx),
    -1,
  )
  const hasVisibleContent = message.parts.some((part) => {
    if (part.type === 'text' || part.type === 'thinking') {
      return part.text.trim().length > 0
    }
    return true
  })
  const shouldShowInitialLoader = isAssistant && isStreaming && !hasVisibleContent

  const handleCopy = useCallback(async () => {
    const textContent = message.parts
      .filter((p): p is ChatMessageTextPart => p.type === 'text')
      .map((p) => p.text)
      .join('\n')

    if (!textContent) return

    try {
      await navigator.clipboard.writeText(textContent)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      // clipboard API may fail in some contexts
    }
  }, [message.parts])

  const handleOpenCitation = useCallback(async (part: ChatMessageCitationPart) => {
    if (part.documentId) {
      await openDocumentInTab(part.documentId, part.documentName ?? part.title ?? part.documentId)
      jumpToCitation({
        documentId: part.documentId,
        startOffset: part.startOffset,
        endOffset: part.endOffset,
        offsetScope: part.offsetScope,
        page: part.page,
        paragraph: part.paragraph,
        quote: part.quote,
      })
      return
    }

    if (part.url) {
      await openWebLinkInTab(part.url, part.title)
    }
  }, [jumpToCitation, openDocumentInTab, openWebLinkInTab])

  const handleOpenWikiLink = useCallback(async (slug: string, title: string) => {
    await openWikiFilePreviewTab(slug, title)
  }, [openWikiFilePreviewTab])

  const markdownComponents = useMemo(
    () => createChatMarkdownComponents({ onOpenWikiLink: handleOpenWikiLink }),
    [handleOpenWikiLink],
  )

  return (
    <motion.div
      className={`group flex ${
        isUser
          ? 'flex-row-reverse gap-3'
          : shouldShowInitialLoader
            ? 'flex-row gap-1.5'
            : 'flex-row gap-3'
      }`}
      initial={shouldAnimateMount ? { opacity: 0, y: 8 } : false}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2 }}
    >
      {/* Avatar */}
      <div
        className={`shrink-0 w-7 h-7 rounded-lg flex items-center justify-center mt-0.5 ${
          isUser
            ? 'bg-(--chat-user-bg) border border-(--chat-user-border)'
            : 'bg-(--kb-card) border border-(--kb-border)'
        }`}
      >
        {isUser ? (
          <User size={14} strokeWidth={1.8} className="text-(--kb-accent)" />
        ) : (
          <Bot size={14} strokeWidth={1.8} className="text-(--on-surface-variant)" />
        )}
      </div>

      {/* Content */}
      <div
        className={`flex flex-col gap-2 min-w-0 ${
          isUser ? 'items-end max-w-[75%]' : 'flex-1 max-w-full'
        }`}
      >
        {/* Message body */}
        <div
          className={`rounded-2xl ${
            isUser
              ? 'bg-(--chat-user-bg) border border-(--chat-user-border) px-4 py-2.5'
              : shouldShowInitialLoader
                ? 'px-0'
                : 'px-1'
          }`}
        >
          <div className="flex flex-col gap-2">
            {shouldShowInitialLoader ? (
              <div className="py-0.5">
                <HypotrochoidLoader
                  size={30}
                  className="!items-start !justify-start text-(--on-surface)"
                  decorative={false}
                  labelClassName="text-[12px] text-(--on-surface)"
                />
              </div>
            ) : (
              message.parts.map((part, index) => (
                <PartRenderer
                  key={index}
                  part={part}
                  isLastTextPart={index === lastTextPartIndex}
                  isStreaming={isStreaming}
                  onOpenCitation={handleOpenCitation}
                  markdownComponents={markdownComponents}
                />
              ))
            )}
          </div>
        </div>

        {/* Actions bar (hover) */}
        {isAssistant && !isStreaming && message.parts.length > 0 && (
          <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity duration-150 -mt-1">
            <button
              type="button"
              className="p-1 rounded-md hover:bg-(--hover-bg) text-(--outline-variant) hover:text-(--on-surface-variant) transition-colors duration-100 border-0 bg-transparent cursor-pointer inline-flex items-center justify-center"
              onClick={() => void handleCopy()}
              aria-label="复制"
            >
              {copied ? (
                <Check size={14} strokeWidth={2} className="text-emerald-500" />
              ) : (
                <Copy size={14} strokeWidth={1.8} />
              )}
            </button>
            {hasError && (
              <button
                type="button"
                className="p-1 rounded-md hover:bg-(--hover-bg) text-(--outline-variant) hover:text-(--on-surface-variant) transition-colors duration-100 border-0 bg-transparent cursor-pointer inline-flex items-center justify-center"
                onClick={() => void retryLastAssistantMessage()}
                aria-label="重试"
              >
                <RotateCcw size={14} strokeWidth={1.8} />
              </button>
            )}
          </div>
        )}
      </div>
    </motion.div>
  )
})
