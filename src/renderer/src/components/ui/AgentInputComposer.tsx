import type { ReactNode } from 'react'
import { useEffect, useMemo, useState } from 'react'
import { ArrowUp, Brain, Paperclip, Square } from 'lucide-react'
import { motion } from 'framer-motion'
import * as Tooltip from '@radix-ui/react-tooltip'
import type { RichInputSubmitPayload } from '@/shared/ipc'
import { useSkillStore } from '../../store/useSkillStore'
import RichInput from './RichInput'

export type AgentInputComposerVariant = 'home' | 'chat' | 'compact'

export interface AgentInputComposerProps {
  variant?: AgentInputComposerVariant
  placeholder?: string
  isSending?: boolean
  enableSkills?: boolean
  autoFocus?: boolean
  minHeight?: number
  maxHeight?: number
  fontSize?: string
  paddingX?: string
  paddingTop?: string
  paddingBottom?: string
  className?: string
  editorClassName?: string
  showToolbar?: boolean
  toolbarLeft?: ReactNode
  toolbarRight?: ReactNode
  showAttachmentButton?: boolean
  replaceTextRequest?: { id: number; text: string }
  insertTextRequest?: { id: number; text: string }
  onTextChange?: (text: string) => void
  onSubmit?: (payload: RichInputSubmitPayload) => void
  onCancel?: () => void
}

const homeClassName =
  'w-full max-w-[740px] bg-white/55 dark:bg-white/[0.06] backdrop-blur-[20px] backdrop-saturate-[130%] border border-black/[0.08] dark:border-white/10 rounded-[22px] shadow-[0_2px_8px_rgba(0,0,0,0.02),0_8px_32px_rgba(0,0,0,0.04)] dark:shadow-[0_2px_8px_rgba(0,0,0,0.1),0_8px_32px_rgba(0,0,0,0.12)] transition-[border-color,box-shadow] duration-200 focus-within:border-black/[0.14] dark:focus-within:border-white/[0.18] focus-within:shadow-[0_2px_8px_rgba(0,0,0,0.03),0_12px_40px_rgba(0,0,0,0.05)] dark:focus-within:shadow-[0_2px_8px_rgba(0,0,0,0.12),0_12px_40px_rgba(0,0,0,0.16)]'

const chatClassName =
  'w-full bg-(--chat-input-bg) backdrop-blur-[12px] border border-(--chat-input-border) rounded-2xl shadow-[0_1px_4px_rgba(0,0,0,0.02),0_4px_16px_rgba(0,0,0,0.03)] dark:shadow-[0_1px_4px_rgba(0,0,0,0.08),0_4px_16px_rgba(0,0,0,0.1)] transition-[border-color,box-shadow] duration-200 focus-within:border-black/[0.14] dark:focus-within:border-white/[0.16]'

const variantDefaults: Record<AgentInputComposerVariant, {
  className: string
  minHeight: number
  maxHeight: number
  fontSize: string
  paddingX: string
  paddingTop: string
  paddingBottom: string
}> = {
  home: {
    className: homeClassName,
    minHeight: 48,
    maxHeight: 188,
    fontSize: '15px',
    paddingX: '22px',
    paddingTop: '15px',
    paddingBottom: '4px',
  },
  chat: {
    className: chatClassName,
    minHeight: 38,
    maxHeight: 156,
    fontSize: '14px',
    paddingX: '16px',
    paddingTop: '11px',
    paddingBottom: '4px',
  },
  compact: {
    className: '',
    minHeight: 28,
    maxHeight: 120,
    fontSize: '13px',
    paddingX: '12px',
    paddingTop: '7px',
    paddingBottom: '3px',
  },
}

const mentionButtonClass =
  'agent-input-thinking-button inline-flex h-[30px] items-center gap-1.5 rounded-full border px-2.5 text-[11px] font-medium shadow-none transition-[background,border-color,color,box-shadow,transform] duration-[160ms] active:scale-[0.98]'

const iconButtonClass =
  'inline-flex h-8 w-8 items-center justify-center rounded-[10px] border-0 bg-transparent text-[var(--outline-variant)] transition-[background,color] duration-[160ms] hover:bg-black/[0.06] hover:text-[var(--on-surface-variant)] dark:hover:bg-white/[0.08]'

function DefaultToolbarLeft({
  thinkingEnabled,
  onThinkingEnabledChange,
  variant,
}: {
  thinkingEnabled: boolean
  onThinkingEnabledChange: (enabled: boolean) => void
  variant: AgentInputComposerVariant
}) {
  if (variant !== 'home') return null
  return (
    <Tooltip.Root delayDuration={250}>
      <Tooltip.Trigger asChild>
        <button
          type="button"
          className={mentionButtonClass}
          data-active={thinkingEnabled ? 'true' : 'false'}
          aria-label={thinkingEnabled ? '关闭 Thinking' : '开启 Thinking'}
          aria-pressed={thinkingEnabled}
          onClick={() => onThinkingEnabledChange(!thinkingEnabled)}
        >
          <Brain size={14} strokeWidth={thinkingEnabled ? 2.2 : 1.8} />
          <span>Thinking</span>
        </button>
      </Tooltip.Trigger>
      <Tooltip.Portal>
        <Tooltip.Content
          className="z-[100] max-w-[240px] rounded-md bg-[rgba(30,30,30,0.92)] px-2.5 py-1.5 text-[11px] leading-4 text-white shadow-lg dark:bg-[rgba(240,240,240,0.95)] dark:text-[#1a1a1a]"
          side="top"
          sideOffset={8}
        >
          {thinkingEnabled ? '已开启 Thinking，本次回复会请求模型输出思考过程。' : '开启 Thinking，本次回复会请求模型输出思考过程。'}
          <Tooltip.Arrow className="fill-[rgba(30,30,30,0.92)] dark:fill-[rgba(240,240,240,0.95)]" />
        </Tooltip.Content>
      </Tooltip.Portal>
    </Tooltip.Root>
  )
}

function DefaultToolbarRight({
  isSending,
  onCancel,
  showAttachmentButton,
  variant,
}: {
  isSending: boolean
  onCancel?: () => void
  showAttachmentButton: boolean
  variant: AgentInputComposerVariant
}) {
  const sendClassName = variant === 'compact'
    ? 'inline-flex h-[30px] w-[30px] items-center justify-center rounded-full bg-[var(--kb-accent)] text-white transition-[transform,opacity] duration-100 hover:opacity-[0.85] active:scale-[0.92]'
    : 'inline-flex h-[34px] w-[34px] items-center justify-center rounded-xl border-0 bg-[var(--on-surface)] text-white opacity-85 transition-[background,transform,opacity] duration-[160ms] hover:scale-[1.04] hover:opacity-100 active:scale-[0.96] dark:text-[#1a1a1a]'

  if (isSending && onCancel) {
    return (
      <motion.button
        type="button"
        className="inline-flex h-8 w-8 items-center justify-center rounded-lg border-0 bg-(--on-surface) text-white opacity-80 transition-[opacity,transform] duration-150 hover:opacity-100 active:scale-95 dark:text-[#1a1a1a]"
        onClick={onCancel}
        aria-label="停止生成"
        whileTap={{ scale: 0.9 }}
      >
        <Square size={14} strokeWidth={0} fill="currentColor" />
      </motion.button>
    )
  }

  return (
    <>
      {showAttachmentButton ? (
        <button type="button" className={iconButtonClass} aria-label="附件">
          <Paperclip size={16} strokeWidth={1.8} />
        </button>
      ) : null}
      <motion.button
        type="button"
        className={sendClassName}
        aria-label="发送"
        data-rich-input-submit="true"
        whileTap={{ scale: 0.9 }}
      >
        <ArrowUp size={variant === 'compact' ? 14 : 16} strokeWidth={2.2} />
      </motion.button>
    </>
  )
}

export default function AgentInputComposer({
  variant = 'chat',
  placeholder,
  isSending = false,
  enableSkills = true,
  autoFocus = false,
  minHeight,
  maxHeight,
  fontSize,
  paddingX,
  paddingTop,
  paddingBottom,
  className,
  editorClassName,
  showToolbar,
  toolbarLeft,
  toolbarRight,
  showAttachmentButton,
  replaceTextRequest,
  insertTextRequest,
  onTextChange,
  onSubmit,
  onCancel,
}: AgentInputComposerProps) {
  const defaults = variantDefaults[variant]
  const [thinkingEnabled, setThinkingEnabled] = useState(false)
  const allSkills = useSkillStore((state) => state.skills)
  const loadSkills = useSkillStore((state) => state.loadSkills)
  const skills = useMemo(
    () => (enableSkills ? allSkills.filter((skill) => skill.enabled) : []),
    [allSkills, enableSkills],
  )

  useEffect(() => {
    if (enableSkills) void loadSkills()
  }, [enableSkills, loadSkills])

  return (
    <RichInput
      placeholder={placeholder}
      minHeight={minHeight ?? defaults.minHeight}
      maxHeight={maxHeight ?? defaults.maxHeight}
      fontSize={fontSize ?? defaults.fontSize}
      paddingX={paddingX ?? defaults.paddingX}
      paddingTop={paddingTop ?? defaults.paddingTop}
      paddingBottom={paddingBottom ?? defaults.paddingBottom}
      autoFocus={autoFocus}
      onSubmit={(payload) => onSubmit?.({ ...payload, thinkingEnabled })}
      onTextChange={onTextChange}
      skillOptions={skills}
      replaceTextRequest={replaceTextRequest}
      insertTextRequest={insertTextRequest}
      className={className ?? defaults.className}
      editorClassName={editorClassName}
      showToolbar={showToolbar}
      toolbarLeft={toolbarLeft ?? (
        <DefaultToolbarLeft
          variant={variant}
          thinkingEnabled={thinkingEnabled}
          onThinkingEnabledChange={setThinkingEnabled}
        />
      )}
      toolbarRight={toolbarRight ?? (
        <DefaultToolbarRight
          isSending={isSending}
          onCancel={onCancel}
          showAttachmentButton={showAttachmentButton ?? variant === 'home'}
          variant={variant}
        />
      )}
    />
  )
}
