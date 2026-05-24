import { BookMarked, Check, ChevronDown, Search, X } from 'lucide-react'
import * as DropdownMenu from '@radix-ui/react-dropdown-menu'
import { useEffect, useMemo, useState } from 'react'
import type { AgentSkill } from '@/shared/ipc'
import { useAgentSkillsStore } from '../../store/useAgentSkillsStore'
import {
  selectSelectedSkillIds,
  useChatStore,
} from '../../store/useChatStore'

type SkillSelectorProps = {
  onClearSkills?: () => void
  onSkillDeselect?: (skill: AgentSkill) => void
  size?: 'sm' | 'md'
  onSkillSelect?: (skill: AgentSkill) => void
}

function sourceLabel(source: string): string {
  switch (source) {
    case 'builtin':
      return '内置'
    case 'zip':
      return '导入'
    default:
      return '自建'
  }
}

export default function SkillSelector({
  onClearSkills,
  onSkillDeselect,
  onSkillSelect,
  size = 'sm',
}: SkillSelectorProps) {
  const [query, setQuery] = useState('')
  const skills = useAgentSkillsStore((s) => s.skills)
  const isLoading = useAgentSkillsStore((s) => s.isLoading)
  const refresh = useAgentSkillsStore((s) => s.refresh)
  const selectedSkillIds = useChatStore(selectSelectedSkillIds)
  const toggleSelectedSkill = useChatStore((s) => s.toggleSelectedSkill)
  const clearSelectedSkills = useChatStore((s) => s.clearSelectedSkills)

  useEffect(() => {
    void refresh()
  }, [refresh])

  const enabledSkills = useMemo(() => skills.filter((skill) => skill.enabled), [skills])
  const filteredSkills = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return enabledSkills
    return enabledSkills.filter((skill) => {
      const haystack = `${skill.name} ${skill.identifier} ${skill.description}`.toLowerCase()
      return haystack.includes(q)
    })
  }, [enabledSkills, query])

  const selectedCount = selectedSkillIds.length
  const height = size === 'md' ? 'h-8' : 'h-7'
  const px = size === 'md' ? 'px-2.5' : 'px-2'
  const fontSize = size === 'md' ? 'text-[13px]' : 'text-[12px]'

  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <button
          type="button"
          className={`inline-flex items-center gap-[5px] ${height} ${px} border rounded-lg ${fontSize} cursor-pointer transition-[background,border-color,color] duration-[160ms] whitespace-nowrap hover:bg-[var(--kb-hover)] hover:border-[var(--kb-card-border-hover)] hover:text-[var(--on-surface)] select-none ${
            selectedCount > 0
              ? 'border-transparent bg-[var(--kb-hover)] text-[var(--on-surface)]'
              : 'border-transparent bg-transparent text-[var(--on-surface-variant)]'
          }`}
          aria-label="选择 Skills"
        >
          <BookMarked size={13} strokeWidth={1.8} />
          <span>Skills</span>
          {selectedCount > 0 && <span className="h-1.5 w-1.5 rounded-full bg-[var(--on-surface)]" aria-hidden="true" />}
          <ChevronDown size={11} strokeWidth={1.8} className="opacity-50" />
        </button>
      </DropdownMenu.Trigger>

      <DropdownMenu.Portal>
        <DropdownMenu.Content
          side="top"
          sideOffset={8}
          align="start"
          className="w-[336px] max-w-[calc(100vw-32px)] rounded-[14px] border border-[var(--kb-menu-border)] bg-[var(--kb-menu-bg)] p-1.5 shadow-[0_10px_34px_rgba(0,0,0,0.11)] backdrop-blur-xl z-50 animate-in fade-in-0 zoom-in-95 slide-in-from-bottom-2 duration-150"
        >
          <div className="px-2 py-1.5">
            <div className="flex items-center gap-2 rounded-lg border border-[var(--kb-border)] bg-[var(--kb-card)] px-2.5 py-1.5">
              <Search size={13} strokeWidth={1.8} className="shrink-0 text-[var(--on-surface-variant)]" />
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="搜索 Skill"
                className="min-w-0 flex-1 border-0 bg-transparent p-0 text-[12px] text-[var(--on-surface)] outline-none placeholder:text-[var(--on-surface-variant)]"
              />
            </div>
          </div>

          {selectedCount > 0 && (
            <button
              type="button"
              className="mx-1 mb-1 flex h-7 w-[calc(100%-8px)] items-center justify-between rounded-lg px-2 text-[12px] text-[var(--on-surface-variant)] transition-colors hover:bg-[var(--kb-hover)]"
              onClick={() => {
                clearSelectedSkills()
                onClearSkills?.()
              }}
            >
              <span>清空已选</span>
              <X size={13} strokeWidth={1.8} />
            </button>
          )}

          <div className="max-h-[280px] overflow-y-auto px-1 pb-1">
            {isLoading ? (
              <div className="px-3 py-6 text-center text-[12px] text-[var(--on-surface-variant)]">加载中</div>
            ) : filteredSkills.length === 0 ? (
              <div className="px-3 py-6 text-center text-[12px] text-[var(--on-surface-variant)]">暂无可用 Skill</div>
            ) : (
              filteredSkills.map((skill) => {
                const selected = selectedSkillIds.includes(skill.id)
                return (
                  <DropdownMenu.CheckboxItem
                    key={skill.id}
                    checked={selected}
                    onCheckedChange={(checked) => {
                      const nextSelected = checked === true
                      toggleSelectedSkill(skill.id)
                      if (nextSelected) onSkillSelect?.(skill)
                      else onSkillDeselect?.(skill)
                    }}
                    onSelect={(event) => event.preventDefault()}
                    className="flex items-start gap-2.5 rounded-[10px] px-2.5 py-2 outline-none transition-colors data-[highlighted]:bg-[var(--kb-hover)]"
                  >
                    <div className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border border-[var(--kb-border)] bg-[var(--kb-card)]">
                      {selected && <Check size={13} strokeWidth={2.2} className="text-[var(--on-surface)]" />}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="truncate text-[13px] leading-tight text-[var(--on-surface)]">{skill.name}</span>
                        <span className="shrink-0 rounded border border-[var(--kb-border)] px-1.5 py-0.5 text-[10px] leading-none text-[var(--on-surface-variant)]">
                          {sourceLabel(skill.source)}
                        </span>
                      </div>
                      <div className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-[var(--on-surface-variant)]">
                        {skill.description}
                      </div>
                    </div>
                  </DropdownMenu.CheckboxItem>
                )
              })
            )}
          </div>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  )
}
