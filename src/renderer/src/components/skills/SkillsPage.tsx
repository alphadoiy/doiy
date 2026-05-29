import { useEffect, useMemo, useState } from 'react'
import { Archive, ChevronDown, Eye, FileText, FolderOpen, Github, Loader2, PackagePlus, Pencil, Plus, Save, Trash2, Upload } from 'lucide-react'
import ReactMarkdown from 'react-markdown'
import * as DropdownMenu from '@radix-ui/react-dropdown-menu'
import * as Switch from '@radix-ui/react-switch'
import { useSkillStore } from '../../store/useSkillStore'
import { useChatStore } from '../../store/useChatStore'
import { useTabStore } from '../../store/useTabStore'
import { wikiRemarkPlugins } from '../markdown/wiki-links'
import { createChatMarkdownComponents } from '../chat/chat-markdown'
import { Dialog } from '../ui'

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

function githubInstallPrompt(url: string): string {
  return [
    '请帮我从 GitHub 安装这个 Skill：',
    url,
    '',
    '请先查看仓库 README 中是否有推荐的安装方式；如果有，优先按 README 说明安装。否则请从仓库或 zip 中寻找 SKILL.md 并导入到本地 Skills。',
  ].join('\n')
}

function renderedSkillMarkdown(skillMd: string): string {
  const trimmed = skillMd.trim()
  if (!trimmed.startsWith('---')) return skillMd

  const end = trimmed.indexOf('\n---', 3)
  if (end < 0) return skillMd

  return trimmed.slice(end + 4).trimStart() || skillMd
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
  const setInputDraft = useChatStore((state) => state.setInputDraft)
  const handleSidebarClick = useTabStore((state) => state.handleSidebarClick)
  const [draft, setDraft] = useState('')
  const [dirty, setDirty] = useState(false)
  const [detailMode, setDetailMode] = useState<'preview' | 'edit'>('preview')
  const [githubUrl, setGithubUrl] = useState('')
  const [importing, setImporting] = useState<'github' | 'local' | null>(null)
  const [importStatus, setImportStatus] = useState<string | null>(null)
  const [githubDialogOpen, setGithubDialogOpen] = useState(false)
  const markdownComponents = useMemo(() => createChatMarkdownComponents(), [])
  const previewMarkdown = useMemo(() => renderedSkillMarkdown(draft), [draft])

  useEffect(() => {
    void loadSkills()
  }, [loadSkills])

  useEffect(() => {
    setDraft(activeSkill?.skillMd ?? '')
    setDirty(false)
  }, [activeSkill?.slug, activeSkill?.skillMd])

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

  const handleLocalImport = async () => {
    setImporting('local')
    setImportStatus(null)
    const imported = await importZip()
    setImportStatus(imported.length > 0 ? `已导入 ${imported.length} 个 Skill` : '未选择文件')
    setImporting(null)
  }

  const handleGithubInstallInChat = async () => {
    const url = githubUrl.trim()
    if (!url) return
    setImporting('github')
    setImportStatus(null)
    setInputDraft(githubInstallPrompt(url))
    await handleSidebarClick('chat')
    setGithubUrl('')
    setGithubDialogOpen(false)
    setImportStatus('已将 GitHub 安装指令填入对话输入框')
    setImporting(null)
  }

  return (
    <div className="flex h-full min-h-0 bg-[var(--surface)] text-[var(--on-surface)]">
      <aside className="flex w-[320px] shrink-0 flex-col border-r border-[var(--kb-border)] bg-[color-mix(in_oklch,var(--surface-container),transparent_28%)] backdrop-blur-xl">
        <div className="flex min-h-[61px] items-center justify-between gap-2 border-b border-[var(--kb-border)] bg-[color-mix(in_oklch,var(--surface),transparent_42%)] px-4 py-3">
          <div>
            <h1 className="text-[15px] font-semibold leading-tight">Skills</h1>
            <p className="mt-1 text-[11px] text-[var(--on-surface-variant)]">保存在 .doiy/skills</p>
          </div>
          <div className="flex items-center gap-1">
            <DropdownMenu.Root>
              <DropdownMenu.Trigger asChild disabled={importing !== null}>
                <button
                  type="button"
                  className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[var(--kb-border)] bg-transparent px-2.5 text-[12px] text-[var(--on-surface-variant)] transition-colors hover:bg-[var(--kb-hover)] hover:text-[var(--on-surface)] disabled:opacity-45"
                >
                  {importing ? <Loader2 size={14} className="animate-spin" /> : <PackagePlus size={14} />}
                  导入
                  <ChevronDown size={12} className="opacity-60" />
                </button>
              </DropdownMenu.Trigger>
              <DropdownMenu.Portal>
                <DropdownMenu.Content
                  align="end"
                  sideOffset={6}
                  className="z-[100] min-w-[190px] rounded-xl border border-[var(--kb-menu-border)] bg-[var(--kb-menu-bg)] p-1.5 shadow-[0_12px_40px_-8px_rgba(0,0,0,0.18)] backdrop-blur-xl"
                >
                  <DropdownMenu.Item
                    className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 outline-none transition-colors data-[highlighted]:bg-[var(--kb-hover)]"
                    onSelect={() => void handleLocalImport()}
                  >
                    <Upload size={14} className="shrink-0 text-[var(--on-surface-variant)]" />
                    <div className="min-w-0">
                      <div className="text-[12px] font-medium text-[var(--on-surface)]">本地 zip</div>
                      <div className="text-[11px] text-[var(--on-surface-variant)]">选择包含 SKILL.md 的压缩包</div>
                    </div>
                  </DropdownMenu.Item>
                  <DropdownMenu.Item
                    className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 outline-none transition-colors data-[highlighted]:bg-[var(--kb-hover)]"
                    onSelect={() => setGithubDialogOpen(true)}
                  >
                    <Github size={14} className="shrink-0 text-[var(--on-surface-variant)]" />
                    <div className="min-w-0">
                      <div className="text-[12px] font-medium text-[var(--on-surface)]">GitHub</div>
                      <div className="text-[11px] text-[var(--on-surface-variant)]">填入对话，让 Agent 安装</div>
                    </div>
                  </DropdownMenu.Item>
                </DropdownMenu.Content>
              </DropdownMenu.Portal>
            </DropdownMenu.Root>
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

        {importStatus ? (
          <div className="border-b border-[var(--kb-border)] px-4 py-2 text-[11px] text-[var(--on-surface-variant)]">
            {importStatus}
          </div>
        ) : null}

        <Dialog
          open={githubDialogOpen}
          title="从 GitHub 安装 Skill"
          description="粘贴 GitHub 仓库地址、archive zip 地址，或任意包含 SKILL.md 的 zip URL；会生成安装指令并填入对话输入框。"
          confirmText="填入对话"
          confirmDisabled={!githubUrl.trim()}
          confirmLoading={importing === 'github'}
          onConfirm={() => void handleGithubInstallInChat()}
          onCancel={() => {
            if (importing) return
            setGithubDialogOpen(false)
          }}
        >
          <div className="flex items-center gap-2 rounded-lg border border-[var(--kb-border)] bg-[var(--surface)] px-3">
            <Github size={15} className="shrink-0 text-[var(--on-surface-variant)]" />
            <input
              autoFocus
              value={githubUrl}
              onChange={(event) => setGithubUrl(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') void handleGithubInstallInChat()
              }}
              placeholder="https://github.com/owner/repo"
              className="h-10 min-w-0 flex-1 bg-transparent text-[13px] text-[var(--on-surface)] outline-none placeholder:text-[var(--on-surface-variant)]"
              disabled={importing !== null}
            />
          </div>
          {importStatus ? (
            <div className="mt-2 text-[11px] text-[var(--on-surface-variant)]">{importStatus}</div>
          ) : null}
        </Dialog>

        {error ? (
          <div className="mx-3 mt-3 rounded-md border border-[var(--kb-border)] bg-[var(--kb-card)] px-3 py-2 text-[12px] text-[var(--kb-danger-fg)]">
            {error}
          </div>
        ) : null}

        <div className="chat-sidebar-scroll min-h-0 flex-1 overflow-y-auto p-2">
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
                className={`mb-1 flex h-[74px] w-full items-start gap-3 rounded-lg border px-3 py-2.5 text-left transition-colors ${
                  selectedSlug === skill.slug
                    ? 'border-[var(--on-surface)] bg-[var(--kb-active)]'
                    : 'border-transparent hover:bg-[var(--kb-hover)]'
                }`}
                onClick={() => void selectSkill(skill.slug)}
              >
                <Archive size={16} className="mt-0.5 shrink-0 text-[var(--on-surface-variant)]" />
                <span className="min-w-0 flex-1 overflow-hidden">
                  <span className="flex items-center gap-2">
                    <span className="truncate text-[13px] font-semibold">{skill.name}</span>
                    {!skill.enabled ? (
                      <span className="shrink-0 rounded border border-[var(--kb-border)] px-1.5 py-0.5 text-[10px] text-[var(--on-surface-variant)]">
                        关闭
                      </span>
                    ) : null}
                  </span>
                  <span className="mt-1 block truncate text-[11px] leading-5 text-[var(--on-surface-variant)]">
                    {skill.description || skill.slug}
                  </span>
                  <span className="mt-0.5 block truncate text-[10px] leading-4 text-[var(--outline-variant)]">
                    {skill.slug}
                  </span>
                </span>
              </button>
            ))
          )}
        </div>
      </aside>

      <section className="flex min-w-0 flex-1 flex-col bg-[color-mix(in_oklch,var(--surface),transparent_12%)]">
        {activeSkill ? (
          <>
            <header className="flex min-h-[61px] items-center justify-between gap-3 border-b border-[var(--kb-border)] bg-[color-mix(in_oklch,var(--surface-container),transparent_45%)] px-5 py-3 backdrop-blur-xl">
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
                <div className="mr-1 inline-flex h-8 items-center rounded-lg border border-[var(--kb-border)] bg-[color-mix(in_oklch,var(--surface),transparent_28%)] p-0.5">
                  <button
                    type="button"
                    className={`inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-[12px] transition-colors ${
                      detailMode === 'preview'
                        ? 'bg-[var(--kb-active)] text-[var(--on-surface)]'
                        : 'text-[var(--on-surface-variant)] hover:bg-[var(--kb-hover)] hover:text-[var(--on-surface)]'
                    }`}
                    onClick={() => setDetailMode('preview')}
                  >
                    <Eye size={13} /> 预览
                  </button>
                  <button
                    type="button"
                    className={`inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-[12px] transition-colors ${
                      detailMode === 'edit'
                        ? 'bg-[var(--kb-active)] text-[var(--on-surface)]'
                        : 'text-[var(--on-surface-variant)] hover:bg-[var(--kb-hover)] hover:text-[var(--on-surface)]'
                    }`}
                    onClick={() => setDetailMode('edit')}
                  >
                    <Pencil size={13} /> 编辑
                  </button>
                </div>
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

            <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_280px]">
              <div className="min-h-0 border-r border-[var(--kb-border)] bg-[color-mix(in_oklch,var(--surface-container),transparent_60%)]">
                {detailMode === 'preview' ? (
                  <div className="skills-stable-scroll h-full overflow-y-auto px-6 py-5">
                    <div className="mx-auto max-w-[860px] rounded-2xl border border-[var(--kb-border)] bg-[color-mix(in_oklch,var(--surface),transparent_22%)] p-6 shadow-[0_1px_0_rgba(255,255,255,0.06)_inset,0_18px_48px_-22px_rgba(0,0,0,0.24)] backdrop-blur-xl">
                      <ReactMarkdown remarkPlugins={wikiRemarkPlugins} components={markdownComponents}>
                        {previewMarkdown}
                      </ReactMarkdown>
                    </div>
                  </div>
                ) : (
                  <textarea
                    value={draft}
                    onChange={(event) => {
                      setDraft(event.target.value)
                      setDirty(true)
                    }}
                    spellCheck={false}
                    className="skills-stable-scroll h-full w-full resize-none overflow-y-auto bg-transparent p-5 font-mono text-[13px] leading-6 text-[var(--on-surface)] outline-none"
                  />
                )}
              </div>
              <aside className="skills-stable-scroll min-h-0 overflow-y-auto bg-[color-mix(in_oklch,var(--surface-container),transparent_34%)] p-4 backdrop-blur-xl">
                <div className="mb-3 flex items-center gap-2 text-[12px] font-semibold">
                  <FolderOpen size={15} /> 文件
                </div>
                <div className="space-y-1">
                  {activeSkill.files.map((file) => (
                    <div key={file.path} className="flex h-8 min-w-0 items-center gap-2 rounded-md border border-transparent px-2 text-[11px] text-[var(--on-surface-variant)] transition-colors hover:border-[var(--kb-border)] hover:bg-[var(--kb-hover)]">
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
