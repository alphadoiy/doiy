import { useState, useCallback, useEffect, useMemo, memo } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import {
  User,
  Bot,
  Copy,
  Check,
  ChevronDown,
  ChevronRight,
  AlertCircle,
  RotateCcw,
  Quote,
  FileText,
  ImageIcon,
  Table,
  Archive,
  File,
  MessageSquare,
  BookOpen,
  BrainCircuit,
} from 'lucide-react'
import type {
  ChatMessage,
  ChatMessagePart,
  ChatMessageTextPart,
  ChatMessageThinkingPart,
  ChatMessageToolPart,
  ChatMessageCitationPart,
  ChatMessageArtifactPart,
  ChatMessageErrorPart,
  ChatMessagePipelinePart,
} from '@/shared/ipc'
import { isToolResultThinkingPlaceholder } from '@/shared/chatThinking'
import { useChatStore } from '../../store/useChatStore'
import { useDocumentViewerStore } from '../../store/useDocumentViewerStore'
import { useTabStore } from '../../store/useTabStore'
import HypotrochoidLoader from '../ui/HypotrochoidLoader'
import { ToolCallCard } from './ToolCallCard'
import ChatMarkdownRenderer from './ChatMarkdownRenderer'
import type { ChatMarkdownComponentOptions } from './chat-markdown'
import { isStreamingMarkdownTextArtifact, normalizeStreamingMarkdownText } from './streaming-markdown-text'
import { createStreamPartKey } from '../streaming-render/engine/streamingRenderEngine'

// ── Part Renderers ──────────────────────────────────────────────────────────

function TextPartView({
  onVisualStreamingChange,
  part,
  isStreaming,
  partKey,
  markdownOptions,
}: {
  onVisualStreamingChange?: (isVisualStreaming: boolean) => void
  part: ChatMessageTextPart
  isStreaming: boolean
  partKey?: string
  markdownOptions: ChatMarkdownComponentOptions
}) {
  const text = normalizeStreamingMarkdownText(part.text)
  if (!text.trim()) return null

  return (
    <ChatMarkdownRenderer
      text={text}
      isStreaming={isStreaming}
      onVisualStreamingChange={onVisualStreamingChange}
      partKey={partKey}
      options={markdownOptions}
    />
  )
}

function ThinkingPartView({ part, isStreaming }: { part: ChatMessageThinkingPart; isStreaming: boolean }) {
  const [expanded, setExpanded] = useState(isStreaming)
  const [userToggled, setUserToggled] = useState(false)
  const isPlaceholder = isToolResultThinkingPlaceholder(part)
  const label = isStreaming || isPlaceholder ? '正在思考' : '已思考'

  useEffect(() => {
    if (userToggled) return

    if (isStreaming) {
      setExpanded(true)
      return
    }

    setExpanded(false)
  }, [isStreaming, userToggled])

  if (!part.text) return null

  return (
    <div className="min-w-0">
      <button
        type="button"
        className="flex min-h-7 max-w-full items-center gap-2 rounded-md border-0 bg-transparent px-0 py-0.5 text-left text-[13px] font-medium text-(--on-surface-variant) transition-colors duration-100 hover:text-(--on-surface) cursor-pointer"
        onClick={() => {
          setUserToggled(true)
          setExpanded(!expanded)
        }}
        aria-expanded={expanded}
      >
        <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-(--chat-thinking-border) bg-transparent text-(--on-surface-variant)">
          <BrainCircuit size={14} strokeWidth={1.8} className={isStreaming ? 'animate-pulse' : undefined} />
        </span>
        <span className="min-w-0 truncate">{label}</span>
        {isStreaming && (
          <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-normal text-(--outline-variant)">
            <span className="h-1.5 w-1.5 rounded-full bg-current animate-pulse" aria-hidden="true" />
            生成中
          </span>
        )}
        {expanded ? (
          <ChevronDown size={13} strokeWidth={2} className="shrink-0 text-(--outline-variant)" />
        ) : (
          <ChevronRight size={13} strokeWidth={2} className="shrink-0 text-(--outline-variant)" />
        )}
      </button>
      <AnimatePresence>
        {expanded && (
          <motion.div
            initial={{ gridTemplateRows: '0fr', opacity: 0 }}
            animate={{ gridTemplateRows: '1fr', opacity: 1 }}
            exit={{ gridTemplateRows: '0fr', opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="grid overflow-hidden"
          >
            <div className="min-h-0 overflow-hidden">
              <div className="ml-3 mt-1 border-l border-(--chat-thinking-border) py-1.5 pl-5 text-[13px] leading-6 text-(--on-surface-variant) whitespace-pre-wrap">
                {part.text}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

function ToolPartView({ part }: { part: ChatMessageToolPart }) {
  return <ToolCallCard part={part} shinyTitle shinyIcon />
}

type VisibleMessagePart = {
  part: ChatMessagePart
  rawIndex: number
}

function visiblePartRenderKey(part: ChatMessagePart, rawIndex: number): string {
  switch (part.type) {
    case 'text':
    case 'thinking':
      return `${part.type}:${part.partId}`
    case 'tool':
      return `tool:${part.toolCallId}`
    case 'citation':
      return `citation:${part.documentId ?? part.url ?? part.title}:${rawIndex}`
    case 'artifact':
      return `artifact:${part.artifact.id ?? part.artifact.path}`
    case 'error':
      return `error:${rawIndex}:${part.message}`
    case 'input_document':
      return `input-document:${rawIndex}`
    case 'pipeline':
      return `pipeline:${rawIndex}`
  }
}

function markdownStreamPartKey(message: ChatMessage, part: ChatMessagePart): string | undefined {
  if (part.type !== 'text' && part.type !== 'thinking') return undefined
  return createStreamPartKey(message.sessionId, message.id, part.partId)
}

export function AssistantPendingLoader({ shouldAnimateMount = true }: { shouldAnimateMount?: boolean }) {
  return (
    <motion.div
      className="group flex flex-row gap-1.5"
      initial={shouldAnimateMount ? { opacity: 0, y: 8 } : false}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2 }}
      aria-live="polite"
    >
      <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-(--kb-border) bg-(--kb-card)">
        <Bot size={14} strokeWidth={1.8} className="text-(--on-surface-variant)" />
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <div className="rounded-2xl px-0">
          <div className="py-0.5">
            <HypotrochoidLoader
              size={30}
              className="!items-start !justify-start text-(--on-surface)"
              decorative={false}
              labelClassName="text-[12px] text-(--on-surface)"
            />
          </div>
        </div>
      </div>
    </motion.div>
  )
}

function visibleMessageParts(parts: ChatMessagePart[]): VisibleMessagePart[] {
  return parts
    .map((part, rawIndex) => ({ part, rawIndex }))
    .filter(({ part }) => part.type !== 'input_document')
    .filter(({ part }) => part.type !== 'pipeline')
    .filter(({ part }) => part.type !== 'text' || !isStreamingMarkdownTextArtifact(part.text))
}

function getPipelinePart(parts: ChatMessagePart[]): ChatMessagePipelinePart | null {
  return parts.find((part): part is ChatMessagePipelinePart => part.type === 'pipeline') ?? null
}

function PipelineBadge({ part }: { part: ChatMessagePipelinePart }) {
  const config = part.mode === 'knowledge'
    ? { label: '知识库', Icon: BookOpen }
    : part.mode === 'wiki'
      ? { label: part.wikiWriteback === false ? 'Wiki' : 'Wiki 写回', Icon: BrainCircuit }
      : { label: '默认', Icon: MessageSquare }
  const Icon = config.Icon

  return (
    <span className="inline-flex h-5 items-center gap-1 rounded-md border border-[var(--kb-border)] bg-[var(--kb-card)] px-1.5 text-[10px] leading-none text-[var(--on-surface-variant)]">
      <Icon size={10} strokeWidth={1.8} />
      <span>{config.label}</span>
    </span>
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

function formatArtifactSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  const kb = bytes / 1024
  if (kb < 1024) return `${kb.toFixed(1)} KB`
  return `${(kb / 1024).toFixed(1)} MB`
}

function ArtifactIcon({ kind }: { kind: ChatMessageArtifactPart['artifact']['kind'] }) {
  const props = { size: 15, strokeWidth: 1.8, className: 'shrink-0' }
  if (kind === 'pdf' || kind === 'markdown' || kind === 'presentation' || kind === 'text') return <FileText {...props} />
  if (kind === 'image') return <ImageIcon {...props} />
  if (kind === 'spreadsheet') return <Table {...props} />
  if (kind === 'archive') return <Archive {...props} />
  return <File {...props} />
}

function ArtifactPartView({
  part,
  onOpen,
}: {
  part: ChatMessageArtifactPart
  onOpen: (part: ChatMessageArtifactPart) => void
}) {
  return (
    <button
      type="button"
      onClick={() => onOpen(part)}
      className="flex w-full max-w-xl items-center gap-3 rounded-lg border border-[var(--kb-border)] bg-[var(--kb-card)] px-3 py-2.5 text-left text-[var(--on-surface)] transition-colors duration-100 hover:bg-[var(--kb-hover)]"
    >
      <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-[var(--kb-border)] bg-[var(--surface-container)] text-[var(--on-surface-variant)]">
        <ArtifactIcon kind={part.artifact.kind} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13px] font-medium">{part.artifact.title}</span>
        <span className="mt-0.5 block truncate text-[11px] text-[var(--on-surface-variant)]">
          {part.artifact.kind.toUpperCase()} · {formatArtifactSize(part.artifact.fileSize)}
        </span>
      </span>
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
  isStreaming,
  partKey,
  onOpenCitation,
  onOpenArtifact,
  markdownOptions,
  onVisualStreamingChange,
}: {
  part: ChatMessagePart
  isStreaming: boolean
  partKey?: string
  onOpenCitation: (part: ChatMessageCitationPart) => void
  onOpenArtifact: (part: ChatMessageArtifactPart) => void
  markdownOptions: ChatMarkdownComponentOptions
  onVisualStreamingChange?: (isVisualStreaming: boolean) => void
}) {
  switch (part.type) {
    case 'text':
      return (
        <TextPartView
          part={part}
          isStreaming={isStreaming}
          onVisualStreamingChange={onVisualStreamingChange}
          partKey={partKey}
          markdownOptions={markdownOptions}
        />
      )
    case 'thinking':
      return <ThinkingPartView part={part} isStreaming={isStreaming} />
    case 'tool':
      return <ToolPartView part={part} />
    case 'citation':
      return <CitationPartView part={part} onOpen={onOpenCitation} />
    case 'artifact':
      return <ArtifactPartView part={part} onOpen={onOpenArtifact} />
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

export default memo(function MessageBubble({
  message,
  isStreaming,
  shouldAnimateMount = true,
}: MessageBubbleProps) {
  const [copied, setCopied] = useState(false)
  const [isVisuallyStreaming, setIsVisuallyStreaming] = useState(false)
  const retryLastAssistantMessage = useChatStore((s) => s.retryLastAssistantMessage)
  const openDocumentInTab = useTabStore((s) => s.openDocumentInTab)
  const openWebLinkInTab = useTabStore((s) => s.openWebLinkInTab)
  const openArtifactInTab = useTabStore((s) => s.openArtifactInTab)
  const openWikiFilePreviewTab = useTabStore((s) => s.openWikiFilePreviewTab)
  const jumpToCitation = useDocumentViewerStore((s) => s.jumpToCitation)

  const isUser = message.role === 'user'
  const isAssistant = message.role === 'assistant'
  const hasError = message.status === 'error'
  const isMessageVisuallyStreaming = isStreaming || isVisuallyStreaming

  useEffect(() => {
    setIsVisuallyStreaming(false)
  }, [message.id])
  const displayParts = useMemo(() => visibleMessageParts(message.parts), [message.parts])
  const pipelinePart = useMemo(() => getPipelinePart(message.parts), [message.parts])
  const shouldShowPipelineBadge = isAssistant && pipelinePart && pipelinePart.mode !== 'default'
  const lastStreamablePartIndex = displayParts.reduce(
    (lastIndex, item, index) =>
      item.part.type === 'text' || item.part.type === 'thinking' ? index : lastIndex,
    -1,
  )
  const hasVisibleContent = displayParts.some(({ part }) => {
    if (part.type === 'text') {
      return normalizeStreamingMarkdownText(part.text).trim().length > 0
    }
    if (part.type === 'thinking') {
      return part.text.trim().length > 0
    }
    return true
  })
  const shouldShowInitialLoader = isAssistant && isStreaming && !hasVisibleContent

  const handleCopy = useCallback(async () => {
    const textContent = displayParts
      .map(({ part }) => part)
      .filter((p): p is ChatMessageTextPart => p.type === 'text')
      .map((p) => normalizeStreamingMarkdownText(p.text))
      .filter((text) => text.trim().length > 0)
      .join('\n')

    if (!textContent) return

    try {
      await navigator.clipboard.writeText(textContent)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      // clipboard API may fail in some contexts
    }
  }, [displayParts])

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

  const handleOpenArtifact = useCallback(async (part: ChatMessageArtifactPart) => {
    await openArtifactInTab(part.artifact)
  }, [openArtifactInTab])

  const markdownOptions = useMemo(
    () => ({ onOpenWikiLink: handleOpenWikiLink }),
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
        {shouldShowPipelineBadge && (
          <div className="flex justify-start -mb-1">
            <PipelineBadge part={pipelinePart} />
          </div>
        )}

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
              displayParts.map(({ part, rawIndex }, index) => (
                <PartRenderer
                  key={visiblePartRenderKey(part, rawIndex)}
                  part={part}
                  isStreaming={isStreaming && index === lastStreamablePartIndex}
                  onVisualStreamingChange={index === lastStreamablePartIndex ? setIsVisuallyStreaming : undefined}
                  partKey={markdownStreamPartKey(message, part)}
                  onOpenCitation={handleOpenCitation}
                  onOpenArtifact={handleOpenArtifact}
                  markdownOptions={markdownOptions}
                />
              ))
            )}
          </div>
        </div>

        {/* Actions bar (hover) */}
        {isAssistant && !isMessageVisuallyStreaming && displayParts.length > 0 && (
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
