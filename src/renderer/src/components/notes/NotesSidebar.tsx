import { Plus, Trash2 } from 'lucide-react'
import { useNotesStore } from '../../store'
import { formatDistance } from 'date-fns'
import { zhCN } from 'date-fns/locale'

interface NotesSidebarProps {
  onSelectNote: (noteId: string) => void
}

export default function NotesSidebar({ onSelectNote }: NotesSidebarProps) {
  const notes = useNotesStore((s) => s.notes)
  const currentNoteId = useNotesStore((s) => s.currentNoteId)
  const createNote = useNotesStore((s) => s.createNote)
  const deleteNote = useNotesStore((s) => s.deleteNote)

  const handleCreateNote = async () => {
    const now = new Date().toLocaleString('zh-CN')
    await createNote(`新建笔记 ${now}`, '')
  }

  const handleDeleteNote = async (id: string) => {
    const confirmed = window.confirm('删除这条笔记？此操作无法撤销。')
    if (!confirmed) return
    await deleteNote(id)
  }

  return (
    <div className="flex w-64 flex-col border-r border-[var(--kb-border)] bg-[var(--surface)]">
      <div className="border-b border-[var(--kb-border)] p-3">
        <button
          onClick={handleCreateNote}
          className="no-drag flex w-full items-center justify-center gap-2 rounded-lg border border-[var(--kb-border)] bg-[var(--on-surface)] px-3 py-2 text-sm font-medium text-[var(--surface)] transition-colors hover:opacity-90"
        >
          <Plus size={16} />
          <span>新建笔记</span>
        </button>
      </div>

      <div className="flex-1 overflow-y-auto">
        {notes.length === 0 ? (
          <div className="p-4 text-center text-xs text-[var(--on-surface-variant)] opacity-60">
            暂无笔记
          </div>
        ) : (
          <div className="p-2">
            {notes.map((note) => {
              const isActive = currentNoteId === note.id

              return (
                <div
                  key={note.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => onSelectNote(note.id)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault()
                      onSelectNote(note.id)
                    }
                  }}
                  className={`group no-drag mb-1 flex w-full box-border items-start gap-2 rounded-lg border p-3 text-left transition-colors ${
                    isActive
                      ? 'border-[var(--kb-border)] bg-[color-mix(in_srgb,var(--kb-card)_86%,var(--on-surface)_14%)]'
                      : 'border-transparent bg-transparent hover:border-[var(--kb-border)]/70 hover:bg-[var(--kb-card)]'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="line-clamp-1 text-sm font-medium text-[var(--on-surface)]">
                      {note.title || '无标题'}
                    </div>
                    <div className="mt-1 text-xs text-[var(--on-surface-variant)] opacity-60">
                      {formatDistance(note.updated_at, Date.now(), {
                        addSuffix: true,
                        locale: zhCN,
                      })}
                    </div>
                    {note.content && (
                      <div className="mt-1 line-clamp-2 text-xs text-[var(--on-surface-variant)] opacity-80">
                        {note.content.slice(0, 100)}
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    aria-label={`删除 ${note.title || '无标题'}`}
                    onClick={(event) => {
                      event.stopPropagation()
                      void handleDeleteNote(note.id)
                    }}
                    className={`mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-transparent text-[var(--on-surface-variant)] transition-all hover:border-[var(--kb-border)] hover:bg-[var(--kb-card)] hover:text-[var(--on-surface)] ${
                      isActive ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                    }`}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
