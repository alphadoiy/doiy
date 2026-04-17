import type { FC } from 'react'
import { MessageSquare, BookOpen, Check, ChevronDown } from 'lucide-react'
import * as DropdownMenu from '@radix-ui/react-dropdown-menu'
import type { ChatPipelineModeConfig } from '@/shared/ipc'
import { useChatStore, selectChatPipelineMode } from '../../store/useChatStore'

const PIPELINE_MODES = [
  { id: 'default', label: '默认模式', description: '纯 Agent 对话', icon: 'MessageSquare' },
  { id: 'knowledge', label: '知识库模式', description: '基于本地文档检索增强回答', icon: 'BookOpen' },
] as const satisfies readonly ChatPipelineModeConfig[]

const MODE_ICONS: Record<string, FC<{ size?: number; strokeWidth?: number }>> = {
  MessageSquare,
  BookOpen,
}

type ModeSelectorProps = {
  size?: 'sm' | 'md'
}

export default function ModeSelector({ size = 'sm' }: ModeSelectorProps) {
  const currentMode = useChatStore(selectChatPipelineMode)
  const setPipelineMode = useChatStore((s) => s.setPipelineMode)

  const active = PIPELINE_MODES.find((m) => m.id === currentMode) ?? PIPELINE_MODES[0]
  const ActiveIcon = MODE_ICONS[active.icon] ?? MessageSquare

  const iconSize = size === 'md' ? 14 : 13
  const fontSize = size === 'md' ? 'text-[13px]' : 'text-[12px]'
  const height = size === 'md' ? 'h-8' : 'h-7'
  const px = size === 'md' ? 'px-3' : 'px-2.5'

  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <button
          type="button"
          className={`inline-flex items-center gap-[5px] ${height} ${px} border border-black/10 dark:border-white/[0.12] rounded-full bg-white/50 dark:bg-white/[0.06] text-[var(--on-surface-variant)] ${fontSize} cursor-pointer transition-[background,border-color,color] duration-[160ms] whitespace-nowrap hover:bg-white/80 dark:hover:bg-white/[0.12] hover:border-black/[0.15] dark:hover:border-white/[0.18] hover:text-[var(--on-surface)] select-none`}
        >
          <ActiveIcon size={iconSize} strokeWidth={1.8} />
          <span>{active.label}</span>
          <ChevronDown size={11} strokeWidth={1.8} className="opacity-50" />
        </button>
      </DropdownMenu.Trigger>

      <DropdownMenu.Portal>
        <DropdownMenu.Content
          side="top"
          sideOffset={6}
          align="start"
          className="min-w-[200px] rounded-xl border border-black/[0.08] dark:border-white/[0.12] bg-white/90 dark:bg-[#2a2a2a]/95 backdrop-blur-xl shadow-[0_8px_30px_rgba(0,0,0,0.08)] dark:shadow-[0_8px_30px_rgba(0,0,0,0.3)] p-1.5 z-50 animate-in fade-in-0 zoom-in-95 slide-in-from-bottom-2 duration-150"
        >
          {PIPELINE_MODES.map((mode) => {
            const Icon = MODE_ICONS[mode.icon] ?? MessageSquare
            const selected = mode.id === currentMode
            return (
              <DropdownMenu.Item
                key={mode.id}
                className="flex items-center gap-2.5 px-2.5 py-2 rounded-lg cursor-pointer outline-none transition-colors duration-100 data-[highlighted]:bg-black/[0.05] dark:data-[highlighted]:bg-white/[0.08]"
                onSelect={() => setPipelineMode(mode.id)}
              >
                <div className="w-7 h-7 rounded-lg bg-black/[0.04] dark:bg-white/[0.06] inline-flex items-center justify-center shrink-0">
                  <Icon size={14} strokeWidth={1.8} className="text-[var(--on-surface-variant)]" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="text-[13px] text-[var(--on-surface)] leading-tight">{mode.label}</div>
                  <div className="text-[11px] text-[var(--on-surface-variant)] leading-tight mt-0.5 opacity-70">{mode.description}</div>
                </div>
                {selected && (
                  <Check size={14} strokeWidth={2} className="text-[var(--on-surface)] shrink-0" />
                )}
              </DropdownMenu.Item>
            )
          })}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  )
}
