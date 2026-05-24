import { ArrowUp, BookMarked, Paperclip, Square, X } from 'lucide-react'
import { motion } from 'framer-motion'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { AgentSkill } from '@/shared/ipc'
import { useAgentSkillsStore } from '../../../store/useAgentSkillsStore'
import { selectSelectedSkillIds, useChatStore } from '../../../store/useChatStore'
import ModeSelector from '../ModeSelector'
import SkillSelector from '../SkillSelector'
import InputEditor, { type InputEditorHandle } from './InputEditor'
import type { MentionState } from './SkillMentionPlugin'

type ChatInputVariant = 'home' | 'conversation'
type ChatInputSource = 'home' | 'chat'

type ChatInputProps = {
  autoFocus?: boolean
  isSending?: boolean
  onCancel?: () => void
  onSubmit: (text: string, source: ChatInputSource) => void
  source: ChatInputSource
  variant: ChatInputVariant
}

const chatInputConfig = {
  home: {
    className: 'w-full max-w-[740px] rounded-[22px]',
    fontSize: '15px',
    maxHeight: 200,
    minHeight: 60,
    paddingBottom: '6px',
    paddingTop: '16px',
    paddingX: '22px',
    placeholder: '有问题尽管问 DOIY',
    sendSize: 'home' as const,
    skillSize: 'md' as const,
    wrapperClassName: 'relative w-full max-w-[740px]',
  },
  conversation: {
    className: 'w-full rounded-2xl',
    fontSize: '14px',
    maxHeight: 160,
    minHeight: 44,
    paddingBottom: '5px',
    paddingTop: '12px',
    paddingX: '16px',
    placeholder: '输入消息，Enter 发送',
    sendSize: 'conversation' as const,
    skillSize: 'sm' as const,
    wrapperClassName: 'relative w-full',
  },
}

const chatInputTransition = {
  duration: 0.22,
  ease: [0.22, 1, 0.36, 1],
} as const

function sameIds(a: string[], b: string[]) {
  if (a.length !== b.length) return false
  return a.every((id, index) => id === b[index])
}

function SubmitButton({
  onClick,
  size,
}: {
  onClick: () => void
  size: 'home' | 'conversation'
}) {
  if (size === 'home') {
    return (
      <button
        type="button"
        className="chat-input-send-button h-9 w-9 rounded-xl"
        aria-label="发送"
        onClick={onClick}
      >
        <ArrowUp size={16} strokeWidth={2.2} />
      </button>
    )
  }

  return (
    <motion.button
      type="button"
      className="chat-input-send-button h-8 w-8 rounded-lg"
      aria-label="发送"
      onClick={onClick}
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
      className="chat-input-send-button h-8 w-8 rounded-lg"
      onClick={onCancel}
      aria-label="停止生成"
      whileTap={{ scale: 0.9 }}
    >
      <Square size={14} strokeWidth={0} fill="currentColor" />
    </motion.button>
  )
}

export default function ChatInput({
  autoFocus = true,
  isSending = false,
  onCancel,
  onSubmit,
  source,
  variant,
}: ChatInputProps) {
  const editorRef = useRef<InputEditorHandle | null>(null)
  const [mention, setMention] = useState<MentionState | null>(null)
  const [activeMentionIndex, setActiveMentionIndex] = useState(0)
  const skills = useAgentSkillsStore((s) => s.skills)
  const refreshSkills = useAgentSkillsStore((s) => s.refresh)
  const selectedSkillIds = useChatStore(selectSelectedSkillIds)
  const setSelectedSkillIds = useChatStore((s) => s.setSelectedSkillIds)
  const clearSelectedSkills = useChatStore((s) => s.clearSelectedSkills)
  const config = chatInputConfig[variant]

  useEffect(() => {
    void refreshSkills()
  }, [refreshSkills])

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
      .slice(0, 7)
  }, [mention, skills])

  const selectedSkills = useMemo(() => {
    return selectedSkillIds
      .map((skillId) => skills.find((skill) => skill.id === skillId))
      .filter((skill): skill is AgentSkill => Boolean(skill))
  }, [selectedSkillIds, skills])

  useEffect(() => {
    setActiveMentionIndex(0)
  }, [mention?.query, mention?.trigger])

  const handleSubmit = useCallback((text: string) => {
    if (isSending) return
    onSubmit(text, source)
    clearSelectedSkills()
    setMention(null)
  }, [clearSelectedSkills, isSending, onSubmit, source])

  const insertSkill = useCallback((skill: AgentSkill, replaceTrigger = false) => {
    const nextSkillIds = Array.from(new Set([...selectedSkillIds, skill.id]))
    if (!sameIds(nextSkillIds, selectedSkillIds)) setSelectedSkillIds(nextSkillIds)
    if (replaceTrigger) editorRef.current?.removeMentionTrigger()
    else editorRef.current?.focus()
    setMention(null)
  }, [selectedSkillIds, setSelectedSkillIds])

  const handleSkillDeselect = useCallback((skill: AgentSkill) => {
    setSelectedSkillIds(selectedSkillIds.filter((skillId) => skillId !== skill.id))
  }, [selectedSkillIds, setSelectedSkillIds])

  const handleClearSkills = useCallback(() => {
    clearSelectedSkills()
  }, [clearSelectedSkills])

  const toolbarLeft = (
    <div className="flex min-w-0 items-center gap-1.5">
      {variant === 'conversation' && <ModeSelector />}
      <SkillSelector
        size={config.skillSize}
        onClearSkills={handleClearSkills}
        onSkillDeselect={handleSkillDeselect}
        onSkillSelect={(skill) => insertSkill(skill)}
      />
    </div>
  )

  const toolbarRight = variant === 'home'
    ? (
        <>
          <button
            type="button"
            className="chat-input-icon-button h-[34px] w-[34px] rounded-[10px]"
            aria-label="附件"
          >
            <Paperclip size={16} strokeWidth={1.8} />
          </button>
          <SubmitButton size={config.sendSize} onClick={() => editorRef.current?.submit()} />
        </>
      )
    : isSending
      ? <StopButton onCancel={onCancel} />
      : <SubmitButton size={config.sendSize} onClick={() => editorRef.current?.submit()} />

  return (
    <div
      className={config.wrapperClassName}
      onKeyDownCapture={(event) => {
        if (!mention || mentionSkills.length === 0) return

        if (event.key === 'ArrowDown') {
          event.preventDefault()
          event.stopPropagation()
          setActiveMentionIndex((index) => (index + 1) % mentionSkills.length)
          return
        }

        if (event.key === 'ArrowUp') {
          event.preventDefault()
          event.stopPropagation()
          setActiveMentionIndex((index) => (index - 1 + mentionSkills.length) % mentionSkills.length)
          return
        }

        if (event.key === 'Enter' && !event.shiftKey) {
          event.preventDefault()
          event.stopPropagation()
          insertSkill(mentionSkills[activeMentionIndex] ?? mentionSkills[0], true)
        }
      }}
    >
      {mention && mentionSkills.length > 0 && (
        <div className="chat-input-mention-menu">
          <div className="chat-input-menu-title">
            <span>{mention.trigger === '/' ? '选择 Skill 命令' : 'Mention Skill'}</span>
            <span className="chat-input-menu-kbd">Enter</span>
          </div>
          {mentionSkills.map((skill, index) => {
            const active = selectedSkillIds.includes(skill.id)
            const highlighted = index === activeMentionIndex
            return (
              <button
                key={skill.id}
                type="button"
                className={`chat-input-menu-item ${highlighted ? 'is-highlighted' : ''}`}
                onMouseDown={(event) => {
                  event.preventDefault()
                  insertSkill(skill, true)
                }}
                onMouseEnter={() => setActiveMentionIndex(index)}
              >
                <div className={`chat-input-menu-icon ${active ? 'is-active' : ''}`}>
                  <BookMarked size={13} strokeWidth={1.8} />
                </div>
                <div className="min-w-0 flex-1 text-left">
                  <div className="truncate text-[13px] font-medium leading-tight text-[var(--on-surface)]">{skill.name}</div>
                  <div className="mt-0.5 line-clamp-1 text-[11px] leading-snug text-[var(--on-surface-variant)]">
                    {skill.description}
                  </div>
                </div>
              </button>
            )
          })}
        </div>
      )}

      <div
        className={`chat-input ${config.className}`}
        data-variant={variant}
        data-has-skills={selectedSkills.length > 0}
      >
        {selectedSkills.length > 0 && (
          <div className="chat-input-header">
            <div className="chat-input-skill-strip">
              {selectedSkills.map((skill) => (
                <motion.button
                  key={skill.id}
                  type="button"
                  className="chat-input-active-skill"
                  onClick={() => handleSkillDeselect(skill)}
                  aria-label={`移除 ${skill.name}`}
                  initial={{ opacity: 0, scale: 0.96 }}
                  animate={{ opacity: 1, scale: 1 }}
                  transition={chatInputTransition}
                >
                  <BookMarked size={12} strokeWidth={1.8} />
                  <span>{skill.name}</span>
                  <X size={12} strokeWidth={1.8} />
                </motion.button>
              ))}
            </div>
          </div>
        )}

        <InputEditor
          ref={editorRef}
          autoFocus={autoFocus}
          fontSize={config.fontSize}
          maxHeight={config.maxHeight}
          minHeight={config.minHeight}
          onMentionStateChange={setMention}
          onSubmit={handleSubmit}
          onTextChange={() => {}}
          paddingBottom={config.paddingBottom}
          paddingTop={config.paddingTop}
          paddingX={config.paddingX}
          placeholder={isSending ? 'AI 正在回复...' : config.placeholder}
          skills={skills}
        />

        <div className="chat-input-footer">
          <div className="chat-input-toolbar-left">{toolbarLeft}</div>
          <div className="chat-input-toolbar-right">{toolbarRight}</div>
        </div>
      </div>
    </div>
  )
}
