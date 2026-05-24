import { ArrowUp, Paperclip, Square } from 'lucide-react'
import { motion } from 'framer-motion'
import { useEffect, useMemo, useState } from 'react'
import type { AgentSkill } from '@/shared/ipc'
import RichInput from '../ui/RichInput'
import { useAgentSkillsStore } from '../../store/useAgentSkillsStore'
import { selectSelectedSkillIds, useChatStore } from '../../store/useChatStore'
import ModeSelector from './ModeSelector'
import SkillSelector from './SkillSelector'

type ChatComposerVariant = 'home' | 'conversation'
type ChatComposerSource = 'home' | 'chat'

type ChatComposerProps = {
  variant: ChatComposerVariant
  isSending?: boolean
  source: ChatComposerSource
  onSubmit: (text: string, source: ChatComposerSource) => void
  onCancel?: () => void
  autoFocus?: boolean
}

const composerConfig = {
  home: {
    placeholder: '有问题尽管问 DOIY',
    minHeight: 60,
    maxHeight: 200,
    fontSize: '15px',
    paddingX: '24px',
    paddingTop: '18px',
    paddingBottom: '10px',
    className: 'w-full max-w-[740px] bg-white/55 dark:bg-white/[0.06] backdrop-blur-[20px] backdrop-saturate-[130%] border border-black/[0.08] dark:border-white/10 rounded-[22px] shadow-[0_2px_8px_rgba(0,0,0,0.02),0_8px_32px_rgba(0,0,0,0.04)] dark:shadow-[0_2px_8px_rgba(0,0,0,0.1),0_8px_32px_rgba(0,0,0,0.12)] transition-[border-color,box-shadow] duration-200 focus-within:border-black/[0.14] dark:focus-within:border-white/[0.18] focus-within:shadow-[0_2px_8px_rgba(0,0,0,0.03),0_12px_40px_rgba(0,0,0,0.05)] dark:focus-within:shadow-[0_2px_8px_rgba(0,0,0,0.12),0_12px_40px_rgba(0,0,0,0.16)]',
    wrapperClassName: 'relative w-full max-w-[740px]',
    skillSize: 'md' as const,
    sendSize: 'home' as const,
  },
  conversation: {
    placeholder: '输入消息，Enter 发送',
    minHeight: 44,
    maxHeight: 160,
    fontSize: '14px',
    paddingX: '18px',
    paddingTop: '13px',
    paddingBottom: '8px',
    className: 'w-full bg-(--chat-input-bg) backdrop-blur-[12px] border border-(--chat-input-border) rounded-2xl shadow-[0_1px_4px_rgba(0,0,0,0.02),0_4px_16px_rgba(0,0,0,0.03)] dark:shadow-[0_1px_4px_rgba(0,0,0,0.08),0_4px_16px_rgba(0,0,0,0.1)] transition-[border-color,box-shadow] duration-200 focus-within:border-black/[0.14] dark:focus-within:border-white/[0.16]',
    wrapperClassName: 'relative w-full',
    skillSize: 'sm' as const,
    sendSize: 'conversation' as const,
  },
}

type MentionState = {
  query: string
  start: number
  end: number
  trigger: '@' | '/'
}

function getMentionState(text: string): MentionState | null {
  const match = /(^|\s)([@/])([\p{L}\p{N}_-]{0,48})$/u.exec(text)
  if (!match || match.index === undefined) return null
  const prefix = match[1] ?? ''
  const trigger = match[2] === '/' ? '/' : '@'
  const query = match[3] ?? ''
  const start = match.index + prefix.length
  return { query, start, end: text.length, trigger }
}

function mentionToken(name: string): string {
  return `@${name.replace(/\s+/g, '-')}`
}

function SubmitButton({ size }: { size: 'home' | 'conversation' }) {
  if (size === 'home') {
    return (
      <button
        type="button"
        className="w-9 h-9 border-0 rounded-xl bg-[var(--on-surface)] text-white dark:text-[#1a1a1a] inline-flex items-center justify-center cursor-pointer transition-[background,transform,opacity] duration-[160ms] opacity-85 hover:opacity-100 hover:scale-[1.04] active:scale-[0.96]"
        aria-label="发送"
        data-rich-input-submit="true"
      >
        <ArrowUp size={16} strokeWidth={2.2} />
      </button>
    )
  }

  return (
    <motion.button
      type="button"
      className="w-8 h-8 border-0 rounded-lg bg-(--on-surface) text-white dark:text-[#1a1a1a] inline-flex items-center justify-center cursor-pointer transition-[opacity,transform] duration-150 opacity-80 hover:opacity-100 active:scale-95"
      aria-label="发送"
      data-rich-input-submit="true"
      whileTap={{ scale: 0.9 }}
    >
      <ArrowUp size={15} strokeWidth={2.2} />
    </motion.button>
  )
}

function StopButton({ onCancel }: { onCancel?: () => void }) {
  return (
    <motion.button
      type="button"
      className="w-8 h-8 border-0 rounded-lg bg-(--on-surface) text-white dark:text-[#1a1a1a] inline-flex items-center justify-center cursor-pointer transition-[opacity,transform] duration-150 opacity-80 hover:opacity-100 active:scale-95"
      onClick={onCancel}
      aria-label="停止生成"
      whileTap={{ scale: 0.9 }}
    >
      <Square size={14} strokeWidth={0} fill="currentColor" />
    </motion.button>
  )
}

export default function ChatComposer({
  variant,
  isSending = false,
  source,
  onSubmit,
  onCancel,
  autoFocus = true,
}: ChatComposerProps) {
  const [draft, setDraft] = useState('')
  const [replaceTextRequest, setReplaceTextRequest] = useState<{ id: number; text: string } | undefined>()
  const [replaceRangeRequest, setReplaceRangeRequest] = useState<{ id: number; from: number; to: number; text: string } | undefined>()
  const [insertTextRequest, setInsertTextRequest] = useState<{ id: number; text: string } | undefined>()
  const skills = useAgentSkillsStore((s) => s.skills)
  const refreshSkills = useAgentSkillsStore((s) => s.refresh)
  const selectedSkillIds = useChatStore(selectSelectedSkillIds)
  const toggleSelectedSkill = useChatStore((s) => s.toggleSelectedSkill)
  const setSelectedSkillIds = useChatStore((s) => s.setSelectedSkillIds)
  const config = composerConfig[variant]

  useEffect(() => {
    void refreshSkills()
  }, [refreshSkills])

  const mention = getMentionState(draft)
  const mentionSkills = useMemo(() => {
    if (!mention) return []
    const q = mention.query.toLowerCase()
    return skills
      .filter((skill) => skill.enabled)
      .filter((skill) => {
        if (!q) return true
        const haystack = `${skill.name} ${skill.identifier} ${skill.description}`.toLowerCase()
        return haystack.includes(q)
      })
      .slice(0, 6)
  }, [mention, skills])
  const mentionTokens = useMemo(() => {
    return skills
      .filter((skill) => selectedSkillIds.includes(skill.id))
      .map((skill) => mentionToken(skill.name))
  }, [selectedSkillIds, skills])

  const handleTextChange = (text: string) => {
    setDraft(text)
    if (selectedSkillIds.length === 0) return

    const nextSelected = selectedSkillIds.filter((skillId) => {
      const skill = skills.find((item) => item.id === skillId)
      if (!skill) return false
      return text.includes(mentionToken(skill.name))
    })

    if (nextSelected.length !== selectedSkillIds.length) {
      setSelectedSkillIds(nextSelected)
    }
  }

  const handleSubmit = (text: string) => {
    if (isSending) return
    onSubmit(text, source)
  }

  const handleMentionSelect = (skill: AgentSkill) => {
    if (!mention) return
    if (!selectedSkillIds.includes(skill.id)) toggleSelectedSkill(skill.id)

    const token = `${mentionToken(skill.name)} `
    const nextText = `${draft.slice(0, mention.start)}${token}${draft.slice(mention.end)}`
    setDraft(nextText)
    setReplaceRangeRequest({ id: Date.now(), from: mention.start, to: mention.end, text: token })
  }

  const handleDropdownSkillSelect = (skill: AgentSkill) => {
    const token = `${mentionToken(skill.name)} `
    const separator = draft.trim().length > 0 && !/\s$/.test(draft) ? ' ' : ''
    setInsertTextRequest({ id: Date.now(), text: `${separator}${token}` })
  }

  const toolbarLeft = (
    <div className="flex min-w-0 items-center gap-1.5">
      {variant === 'conversation' && <ModeSelector />}
      <SkillSelector size={config.skillSize} onSkillSelect={handleDropdownSkillSelect} />
    </div>
  )

  const toolbarRight = variant === 'home'
    ? (
        <>
          <button
            type="button"
            className="w-[34px] h-[34px] border-0 rounded-[10px] bg-transparent text-[var(--outline-variant)] inline-flex items-center justify-center cursor-pointer transition-[background,color] duration-[160ms] hover:bg-black/[0.06] dark:hover:bg-white/[0.08] hover:text-[var(--on-surface-variant)]"
            aria-label="附件"
          >
            <Paperclip size={16} strokeWidth={1.8} />
          </button>
          <SubmitButton size={config.sendSize} />
        </>
      )
    : isSending
      ? <StopButton onCancel={onCancel} />
      : <SubmitButton size={config.sendSize} />

  return (
    <div className={config.wrapperClassName}>
      {mention && mentionSkills.length > 0 && (
        <div className="absolute bottom-[calc(100%+8px)] left-0 z-40 w-[320px] max-w-full rounded-xl border border-black/[0.08] dark:border-white/[0.12] bg-white/95 dark:bg-[#2a2a2a]/95 p-1.5 shadow-[0_8px_30px_rgba(0,0,0,0.08)] backdrop-blur-xl dark:shadow-[0_8px_30px_rgba(0,0,0,0.3)]">
          <div className="px-2 py-1.5 text-[11px] text-[var(--on-surface-variant)]">
            {mention.trigger === '/' ? '选择 Skill 命令' : 'Mention Skill'}
          </div>
          {mentionSkills.map((skill) => {
            const active = selectedSkillIds.includes(skill.id)
            return (
              <button
                key={skill.id}
                type="button"
                className="flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left outline-none transition-colors hover:bg-black/[0.05] dark:hover:bg-white/[0.08]"
                onMouseDown={(event) => {
                  event.preventDefault()
                  handleMentionSelect(skill)
                }}
              >
                <div className={`mt-0.5 h-2 w-2 shrink-0 rounded-full ${active ? 'bg-[var(--on-surface)]' : 'bg-[var(--outline-variant)] opacity-40'}`} />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[13px] leading-tight text-[var(--on-surface)]">{skill.name}</div>
                  <div className="mt-0.5 line-clamp-1 text-[11px] leading-snug text-[var(--on-surface-variant)]">{skill.description}</div>
                </div>
              </button>
            )
          })}
        </div>
      )}
      <RichInput
        placeholder={isSending ? 'AI 正在回复...' : config.placeholder}
        minHeight={config.minHeight}
        maxHeight={config.maxHeight}
        fontSize={config.fontSize}
        paddingX={config.paddingX}
        paddingTop={config.paddingTop}
        paddingBottom={config.paddingBottom}
        autoFocus={autoFocus}
        onSubmit={handleSubmit}
        onTextChange={handleTextChange}
        replaceTextRequest={replaceTextRequest}
        replaceRangeRequest={replaceRangeRequest}
        insertTextRequest={insertTextRequest}
        mentionTokens={mentionTokens}
        className={config.className}
        toolbarLeft={toolbarLeft}
        toolbarRight={toolbarRight}
      />
    </div>
  )
}
