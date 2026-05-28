import { useEffect, useMemo, useState } from 'react'
import { Archive, FileText, FolderOpen, PackagePlus, Plus, Save, Trash2 } from 'lucide-react'
import * as Switch from '@radix-ui/react-switch'
import { useSkillStore } from '../../store/useSkillStore'

const DEFAULT_SKILL = [
  '---',
  'name: 新 Skill',
  'description: 描述这个 Skill 适合在什么场景触发。',
  '---',
  '',
  '# 新 Skill',
  '',
  '写下模型应该遵守的流程、约束、检查清单，以及需要按需读取的支持文件。',
  '',
].join('\n')

function formatTime(value: number): string {
  if (!value) return '-'
  return new Date(value).toLocaleString()
}

export default function SkillsPage() {
  const {
    activeSkill,
    createSkill,
    deleteSkill,
    error,
    importZip,
    isLoading,
    loadSkills,
    selectSkill,
    selectedSlug,
    skills,
    toggleSkill,
    updateSkill,
  } = useSkillStore()
  const [draft, setDraft] = useState('')
  const [dirty, setDirty] = useState(false)

  useEffect(() => {
    void loadSkills()
  }, [loadSkills])

  useEffect(() => {
    setDraft(activeSkill?.skillMd ?? '')
    setDirty(false)
  }, [activeSkill?.slug, activeSkill?.skillMd])

  const selectedSummary = useMemo(
    () => skills.find((skill) => skill.slug === selectedSlug) ?? null,
    [selectedSlug, skills],
  )

  const handleCreate = async () => {
    const skill = await createSkill({
      name: '新 Skill',
      description: '描述这个 Skill 适合在什么场景触发。',
      content: DEFAULT_SKILL,
      enabled: true,
    })
    if (skill) setDraft(skill.skillMd)
  }

  const handleSave = async () => {
    if (!activeSkill) return
    await updateSkill({ slug: activeSkill.slug, skillMd: draft })
    setDirty(false)
  }

  return (
    <div className="flex h-full min-h-0 bg-[var(--surface)] text-[var(--on-surface)]">
      <aside className="flex w-[310px] shrink-0 flex-col border-r border-[var(--kb-border)] bg-[var(--surface-container)]">
        <div className="flex items-center justify-between gap-2 border-b border-[var(--kb-border)] px-4 py-3">
          <div>
            <h1 className="text-[15px] font-semibold leading-tight">Skills</h1>
            <p className="mt-1 text-[11px] text-[var(--on-surface-variant)]">保存在 .doiy/skills</p>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-[var(--kb-border)] bg-transparent text-[var(--on-surface-variant)] transition-colors hover:bg-[var(--kb-hover)] hover:text-[var(--on-surface)]"
              onClick={() => void importZip()}
              aria-label="导入 Skill zip"
              title="导入 Skill zip"
            >
              <PackagePlus size={15} />
            </button>
            <button
              type="button"
              className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-[var(--kb-border)] bg-[var(--on-surface)] text-white transition-opacity hover:opacity-90 dark:text-[#1a1a1a]"
              onClick={() => void handleCreate()}
              aria-label="新建 Skill"
              title="新建 Skill"
            >
              <Plus size={15} />
            </button>
          </div>
        </div>

        {error ? (
          <div className="mx-3 mt-3 rounded-md border border-[var(--kb-border)] bg-[var(--kb-card)] px-3 py-2 text-[12px] text-[var(--kb-danger-fg)]">
            {error}
          </div>
        ) : null}

        <div className="min-h-0 flex-1 overflow-y-auto p-2">
          {isLoading ? (
            <div className="p-3 text-[12px] text-[var(--on-surface-variant)]">加载中...</div>
          ) : skills.length === 0 ? (
            <div className="rounded-lg border border-dashed border-[var(--kb-border)] p-4 text-[12px] text-[var(--on-surface-variant)]">
              还没有 Skill。可以新建，或导入包含 SKILL.md 的 zip。
            </div>
          ) : (
            skills.map((skill) => (
              <button
                key={skill.slug}
                type="button"
                className={`mb-1 flex w-full items-start gap-3 rounded-lg border px-3 py-2.5 text-left transition-colors ${
                  selectedSlug === skill.slug
                    ? 'border-[var(--on-surface)] bg-[var(--kb-active)]'
                    : 'border-transparent hover:bg-[var(--kb-hover)]'
                }`}
                onClick={() => void selectSkill(skill.slug)}
              >
                <Archive size={16} className="mt-0.5 shrink-0 text-[var(--on-surface-variant)]" />
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-2">
                    <span className="truncate text-[13px] font-semibold">{skill.name}</span>
                    {!skill.enabled ? (
                      <span className="rounded border border-[var(--kb-border)] px-1.5 py-0.5 text-[10px] text-[var(--on-surface-variant)]">
                        关闭
                      </span>
                    ) : null}
                  </span>
                  <span className="mt-1 line-clamp-2 block text-[11px] leading-5 text-[var(--on-surface-variant)]">
                    {skill.description || skill.slug}
                  </span>
                </span>
              </button>
            ))
          )}
        </div>
      </aside>

      <section className="flex min-w-0 flex-1 flex-col">
        {activeSkill ? (
          <>
            <header className="flex items-center justify-between gap-3 border-b border-[var(--kb-border)] px-5 py-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h2 className="truncate text-[16px] font-semibold">{activeSkill.name}</h2>
                  <span className="rounded border border-[var(--kb-border)] px-2 py-0.5 text-[11px] text-[var(--on-surface-variant)]">
                    {activeSkill.slug}
                  </span>
                </div>
                <p className="mt-1 truncate text-[12px] text-[var(--on-surface-variant)]">
                  {activeSkill.description || '无描述'} · {activeSkill.fileCount} 个文件 · {formatTime(activeSkill.updatedAt)}
                </p>
              </div>

              <div className="flex shrink-0 items-center gap-2">
                <label className="flex items-center gap-2 text-[12px] text-[var(--on-surface-variant)]">
                  <Switch.Root
                    checked={activeSkill.enabled}
                    onCheckedChange={(checked) => void toggleSkill(activeSkill.slug, checked)}
                    className="relative h-5 w-9 rounded-full border border-[var(--kb-border)] bg-[var(--kb-hover)] data-[state=checked]:bg-[var(--on-surface)]"
                  >
                    <Switch.Thumb className="block h-4 w-4 translate-x-0.5 rounded-full bg-[var(--surface)] transition-transform data-[state=checked]:translate-x-[18px]" />
                  </Switch.Root>
                  启用
                </label>
                <button
                  type="button"
                  className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[var(--kb-border)] bg-transparent px-2.5 text-[12px] text-[var(--on-surface-variant)] transition-colors hover:bg-[var(--kb-hover)] hover:text-[var(--on-surface)]"
                  onClick={() => void deleteSkill(activeSkill.slug)}
                >
                  <Trash2 size={14} /> 删除
                </button>
                <button
                  type="button"
                  className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[var(--on-surface)] bg-[var(--on-surface)] px-3 text-[12px] font-medium text-white transition-opacity hover:opacity-90 disabled:opacity-45 dark:text-[#1a1a1a]"
                  disabled={!dirty}
                  onClick={() => void handleSave()}
                >
                  <Save size={14} /> 保存
                </button>
              </div>
            </header>

            <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_260px]">
              <div className="min-h-0 border-r border-[var(--kb-border)]">
                <textarea
                  value={draft}
                  onChange={(event) => {
                    setDraft(event.target.value)
                    setDirty(true)
                  }}
                  spellCheck={false}
                  className="h-full w-full resize-none bg-transparent p-5 font-mono text-[13px] leading-6 text-[var(--on-surface)] outline-none"
                />
              </div>
              <aside className="min-h-0 overflow-y-auto p-4">
                <div className="mb-3 flex items-center gap-2 text-[12px] font-semibold">
                  <FolderOpen size={15} /> 文件
                </div>
                <div className="space-y-1">
                  {activeSkill.files.map((file) => (
                    <div key={file.path} className="flex min-w-0 items-center gap-2 rounded-md px-2 py-1.5 text-[11px] text-[var(--on-surface-variant)]">
                      <FileText size={13} className="shrink-0" />
                      <span className="truncate">{file.path}</span>
                    </div>
                  ))}
                </div>
              </aside>
            </div>
          </>
        ) : (
          <div className="grid h-full place-items-center text-center text-[13px] text-[var(--on-surface-variant)]">
            <div>
              <Archive className="mx-auto mb-3" size={26} />
              <p>选择一个 Skill，或新建/导入 Skill。</p>
            </div>
          </div>
        )}
      </section>
    </div>
  )
}
