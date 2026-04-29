import { MessageSquare, BookOpen, BrainCircuit, Check, ChevronDown } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import * as DropdownMenu from '@radix-ui/react-dropdown-menu'
import * as Switch from '@radix-ui/react-switch'
import type { ChatPipelineModeConfig } from '@/shared/ipc'
import {
  useChatStore,
  selectChatPipelineMode,
  selectWikiWritebackEnabled,
} from '../../store/useChatStore'

const PIPELINE_MODES = [
  { id: 'default', label: '默认模式', description: '纯 Agent 对话', icon: 'MessageSquare' },
  { id: 'knowledge', label: '知识库模式', description: '基于本地文档检索增强回答', icon: 'BookOpen' },
  { id: 'wiki', label: 'Wiki 模式', description: '综合知识、交叉引用、自动更新知识库', icon: 'BrainCircuit' },
] as const satisfies readonly ChatPipelineModeConfig[]

const MODE_ICONS: Record<string, LucideIcon> = {
  MessageSquare,
  BookOpen,
  BrainCircuit,
}

type ModeSelectorProps = {
  size?: 'sm' | 'md'
}

export default function ModeSelector({ size = 'sm' }: ModeSelectorProps) {
  const currentMode = useChatStore(selectChatPipelineMode)
  const wikiWritebackEnabled = useChatStore(selectWikiWritebackEnabled)
  const setPipelineMode = useChatStore((s) => s.setPipelineMode)
  const setWikiWritebackEnabled = useChatStore((s) => s.setWikiWritebackEnabled)

  const active = PIPELINE_MODES.find((m) => m.id === currentMode) ?? PIPELINE_MODES[0]
  const ActiveIcon = MODE_ICONS[active.icon] ?? MessageSquare

  const iconSize = size === 'md' ? 14 : 13
  const fontSize = size === 'md' ? 'text-[13px]' : 'text-[12px]'
  const height = size === 'md' ? 'h-8' : 'h-7'
  const px = size === 'md' ? 'px-3' : 'px-2.5'

  return (
    <div className="inline-flex items-center gap-1.5">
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

      {currentMode === 'wiki' && (
        <div
          className={`inline-flex items-center gap-1.5 ${height} px-2 border rounded-full text-[11px] transition-colors duration-150 ${
            wikiWritebackEnabled
              ? 'bg-[var(--chat-writeback-bg-active)] border-[var(--chat-writeback-border-active)] text-[var(--on-surface)]'
              : 'bg-[var(--chat-writeback-bg)] border-[var(--chat-writeback-border)] text-[var(--on-surface-variant)]'
          }`}
        >
          <span>写回</span>
          <Switch.Root
            checked={wikiWritebackEnabled}
            onCheckedChange={setWikiWritebackEnabled}
            aria-label="Wiki 查询后自动写回"
            className="relative h-4 w-7 rounded-full transition-colors duration-150 bg-[var(--chat-writeback-track)] data-[state=checked]:bg-[var(--chat-writeback-track-active)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--chat-writeback-focus-ring)]"
          >
            <Switch.Thumb className="absolute top-0.5 left-0.5 block h-3 w-3 rounded-full bg-[var(--chat-writeback-thumb)] transition-transform duration-150 data-[state=checked]:translate-x-3.5 data-[state=unchecked]:translate-x-0" />
          </Switch.Root>
        </div>
      )}
    </div>
  )
}
