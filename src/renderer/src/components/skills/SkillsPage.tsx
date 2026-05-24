import { Archive, BookMarked, CheckCircle2, Download, FileText, Search, ToggleLeft, ToggleRight } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { useAgentSkillsStore } from '../../store/useAgentSkillsStore'

function formatDate(value: number): string {
  if (!value) return '-'
  return new Intl.DateTimeFormat('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(value))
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

function stripSkillFrontmatter(content: string): string {
  const trimmed = content.trimStart()
  if (!trimmed.startsWith('---')) return content.trim()
  const end = trimmed.indexOf('\n---', 3)
  if (end < 0) return content.trim()
  return trimmed.slice(end + 4).trim()
}

export default function SkillsPage() {
  const [query, setQuery] = useState('')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const skills = useAgentSkillsStore((s) => s.skills)
  const detailById = useAgentSkillsStore((s) => s.detailById)
  const isLoading = useAgentSkillsStore((s) => s.isLoading)
  const error = useAgentSkillsStore((s) => s.error)
  const refresh = useAgentSkillsStore((s) => s.refresh)
  const fetchDetail = useAgentSkillsStore((s) => s.fetchDetail)
  const updateSkill = useAgentSkillsStore((s) => s.updateSkill)
  const importZip = useAgentSkillsStore((s) => s.importZip)

  useEffect(() => {
    void refresh()
  }, [refresh])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return skills
    return skills.filter((skill) => {
      const haystack = `${skill.name} ${skill.identifier} ${skill.description} ${skill.source}`.toLowerCase()
      return haystack.includes(q)
    })
  }, [query, skills])

  const selectedSkill = skills.find((skill) => skill.id === selectedId) ?? filtered[0] ?? null
  const detail = selectedSkill ? detailById[selectedSkill.id] : null

  useEffect(() => {
    if (!selectedSkill) return
    void fetchDetail(selectedSkill.id)
  }, [fetchDetail, selectedSkill])

  const enabledCount = skills.filter((skill) => skill.enabled).length
  const renderedDescription = stripSkillFrontmatter(detail?.content ?? '')

  return (
    <div className="flex h-full min-h-0 flex-col bg-transparent">
      <header className="flex shrink-0 items-center justify-between border-b border-[var(--kb-border)] px-6 py-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-[15px] font-semibold text-[var(--on-surface)]">
            <BookMarked size={17} strokeWidth={1.8} />
            <span>Skills</span>
          </div>
          <div className="mt-1 text-[12px] text-[var(--on-surface-variant)]">
            {enabledCount} 启用 / {skills.length} 总数
          </div>
        </div>
        <button
          type="button"
          className="inline-flex h-8 items-center gap-2 rounded-lg border border-[var(--kb-border)] bg-transparent px-3 text-[12px] font-medium text-[var(--on-surface)] transition-colors hover:bg-[var(--kb-hover)]"
          onClick={() => void importZip()}
        >
          <Download size={14} strokeWidth={1.8} />
          <span>导入</span>
        </button>
      </header>

      <div className="grid min-h-0 flex-1 grid-cols-[minmax(280px,360px)_minmax(0,1fr)]">
        <aside className="flex min-h-0 flex-col border-r border-[var(--kb-border)]">
          <div className="shrink-0 p-3">
            <label className="flex h-9 items-center gap-2 rounded-lg border border-[var(--kb-border)] bg-transparent px-3">
              <Search size={14} strokeWidth={1.8} className="text-[var(--on-surface-variant)]" />
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="搜索 Skill"
                className="min-w-0 flex-1 border-0 bg-transparent p-0 text-[13px] text-[var(--on-surface)] outline-none placeholder:text-[var(--on-surface-variant)]"
              />
            </label>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
            {isLoading ? (
              <div className="px-3 py-8 text-center text-[13px] text-[var(--on-surface-variant)]">加载中</div>
            ) : filtered.length === 0 ? (
              <div className="px-3 py-8 text-center text-[13px] text-[var(--on-surface-variant)]">没有匹配的 Skill</div>
            ) : (
              filtered.map((skill) => {
                const active = selectedSkill?.id === skill.id
                return (
                  <button
                    key={skill.id}
                    type="button"
                    className={`mb-1 flex w-full items-start gap-3 rounded-lg border p-3 text-left transition-colors ${
                      active
                        ? 'border-[var(--kb-card-border-hover)] bg-[var(--kb-active)]'
                        : 'border-transparent bg-transparent hover:border-[var(--kb-border)] hover:bg-[var(--kb-hover)]'
                    }`}
                    onClick={() => setSelectedId(skill.id)}
                  >
                    <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--kb-border)] bg-transparent text-[var(--on-surface-variant)]">
                      {skill.enabled ? <CheckCircle2 size={16} strokeWidth={1.8} /> : <Archive size={16} strokeWidth={1.8} />}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="truncate text-[13px] font-medium text-[var(--on-surface)]">{skill.name}</span>
                        <span className="shrink-0 rounded border border-[var(--kb-border)] px-1.5 py-0.5 text-[10px] leading-none text-[var(--on-surface-variant)]">
                          {sourceLabel(skill.source)}
                        </span>
                      </div>
                      <div className="mt-1 line-clamp-2 text-[12px] leading-snug text-[var(--on-surface-variant)]">
                        {skill.description}
                      </div>
                    </div>
                  </button>
                )
              })
            )}
          </div>
        </aside>

        <section className="min-h-0 overflow-y-auto p-6">
          {error && (
            <div className="mb-4 rounded-lg border border-[var(--kb-danger-bg)] bg-[var(--kb-danger-bg)] px-3 py-2 text-[12px] text-[var(--kb-danger-fg)]">
              {error}
            </div>
          )}

          {!selectedSkill ? (
            <div className="grid h-full place-items-center text-[13px] text-[var(--on-surface-variant)]">
              选择一个 Skill 查看详情
            </div>
          ) : (
            <div className="mx-auto max-w-[820px]">
              <div className="mb-5 flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <h1 className="truncate text-[22px] font-semibold tracking-normal text-[var(--on-surface)]">
                    {selectedSkill.name}
                  </h1>
                  <p className="mt-2 max-w-[680px] text-[13px] leading-6 text-[var(--on-surface-variant)]">
                    {selectedSkill.description}
                  </p>
                </div>
                <button
                  type="button"
                  className="inline-flex h-8 shrink-0 items-center gap-2 rounded-lg border border-[var(--kb-border)] bg-transparent px-3 text-[12px] text-[var(--on-surface)] transition-colors hover:bg-[var(--kb-hover)]"
                  onClick={() => void updateSkill({ id: selectedSkill.id, enabled: !selectedSkill.enabled })}
                >
                  {selectedSkill.enabled ? <ToggleRight size={16} strokeWidth={1.8} /> : <ToggleLeft size={16} strokeWidth={1.8} />}
                  <span>{selectedSkill.enabled ? '已启用' : '已停用'}</span>
                </button>
              </div>

              <div className="mb-5 grid grid-cols-3 gap-2">
                <div className="rounded-lg border border-[var(--kb-border)] bg-transparent p-3">
                  <div className="text-[11px] text-[var(--on-surface-variant)]">标识</div>
                  <div className="mt-1 truncate text-[13px] text-[var(--on-surface)]">{selectedSkill.identifier}</div>
                </div>
                <div className="rounded-lg border border-[var(--kb-border)] bg-transparent p-3">
                  <div className="text-[11px] text-[var(--on-surface-variant)]">来源</div>
                  <div className="mt-1 text-[13px] text-[var(--on-surface)]">{sourceLabel(selectedSkill.source)}</div>
                </div>
                <div className="rounded-lg border border-[var(--kb-border)] bg-transparent p-3">
                  <div className="text-[11px] text-[var(--on-surface-variant)]">更新</div>
                  <div className="mt-1 text-[13px] text-[var(--on-surface)]">{formatDate(selectedSkill.updatedAt)}</div>
                </div>
              </div>

              <div className="rounded-lg border border-[var(--kb-border)] bg-transparent">
                <div className="flex items-center gap-2 border-b border-[var(--kb-border)] px-4 py-3 text-[13px] font-medium text-[var(--on-surface)]">
                  <FileText size={15} strokeWidth={1.8} />
                  <span>说明</span>
                </div>
                <div className="max-h-[52vh] overflow-auto px-4 py-4">
                  {detail ? (
                    <ReactMarkdown
                      remarkPlugins={[remarkGfm]}
                      components={{
                        h1: ({ children }) => <h1 className="mb-3 mt-1 text-[19px] font-semibold text-[var(--on-surface)]">{children}</h1>,
                        h2: ({ children }) => <h2 className="mb-2 mt-5 text-[15px] font-semibold text-[var(--on-surface)]">{children}</h2>,
                        h3: ({ children }) => <h3 className="mb-2 mt-4 text-[13px] font-semibold text-[var(--on-surface)]">{children}</h3>,
                        p: ({ children }) => <p className="mb-3 text-[13px] leading-6 text-[var(--on-surface)]">{children}</p>,
                        ul: ({ children }) => <ul className="mb-3 list-disc space-y-1 pl-5 text-[13px] leading-6 text-[var(--on-surface)]">{children}</ul>,
                        ol: ({ children }) => <ol className="mb-3 list-decimal space-y-1 pl-5 text-[13px] leading-6 text-[var(--on-surface)]">{children}</ol>,
                        li: ({ children }) => <li className="pl-1">{children}</li>,
                        blockquote: ({ children }) => (
                          <blockquote className="my-3 border-l-2 border-[var(--kb-border)] pl-3 text-[13px] text-[var(--on-surface-variant)]">
                            {children}
                          </blockquote>
                        ),
                        code: ({ children, className }) => {
                          const block = /language-/.test(className ?? '')
                          if (block) {
                            return (
                              <code className="block overflow-x-auto rounded-lg border border-[var(--kb-border)] bg-transparent px-3 py-2 text-[12px] leading-5 text-[var(--on-surface)]">
                                {children}
                              </code>
                            )
                          }
                          return (
                            <code className="rounded border border-[var(--kb-border)] bg-transparent px-1 py-0.5 text-[12px] text-[var(--on-surface)]">
                              {children}
                            </code>
                          )
                        },
                        pre: ({ children }) => <pre className="mb-3 overflow-x-auto bg-transparent">{children}</pre>,
                        a: ({ children, href }) => (
                          <a className="text-[var(--on-surface)] underline decoration-[var(--kb-border)] underline-offset-4" href={href}>
                            {children}
                          </a>
                        ),
                      }}
                    >
                      {renderedDescription || selectedSkill.description}
                    </ReactMarkdown>
                  ) : (
                    <div className="text-[13px] text-[var(--on-surface-variant)]">加载中</div>
                  )}
                </div>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  )
}
