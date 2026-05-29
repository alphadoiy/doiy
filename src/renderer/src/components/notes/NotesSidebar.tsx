import { ChevronRight, Edit2, Plus, Trash2 } from 'lucide-react'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { useEffect, useRef, useState, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react'
import { formatDistance } from 'date-fns'
import { zhCN } from 'date-fns/locale'
import {
  useKnowledgeActionsStore,
  useKnowledgeStore,
  useNotesStore,
  type FolderWithChildren,
} from '../../store'
import KnowledgeModal from '../knowledge/KnowledgeModal'

interface NotesSidebarProps {
  onSelectNote: (noteId: string) => void
}

interface NoteContextMenuState {
  x: number
  y: number
  noteId: string
  noteTitle: string
}

interface RenameDialogState {
  noteId: string
  originalTitle: string
  title: string
}

export default function NotesSidebar({ onSelectNote }: NotesSidebarProps) {
  const notes = useNotesStore((s) => s.notes)
  const currentNoteId = useNotesStore((s) => s.currentNoteId)
  const createNote = useNotesStore((s) => s.createNote)
  const deleteNote = useNotesStore((s) => s.deleteNote)
  const renameNote = useNotesStore((s) => s.renameNote)
  const listLinkedDocumentNames = useNotesStore((s) => s.listLinkedDocumentNames)

  const folderTree = useKnowledgeStore((s) => s.folderTree)
  const loadFolders = useKnowledgeActionsStore((s) => s.loadFolders)
  const createDocumentFromNote = useKnowledgeActionsStore((s) => s.createDocumentFromNote)

  const prefersReducedMotion = useReducedMotion()
  const menuRef = useRef<HTMLDivElement>(null)

  const [contextMenu, setContextMenu] = useState<NoteContextMenuState | null>(null)
  const [renameDialog, setRenameDialog] = useState<RenameDialogState | null>(null)

  const itemTransition = prefersReducedMotion
    ? { duration: 0 }
    : { duration: 0.26, ease: [0.22, 1, 0.36, 1] as const }

  const layoutTransition = prefersReducedMotion
    ? { duration: 0 }
    : { type: 'spring' as const, stiffness: 280, damping: 30, mass: 1.05 }

  const closeContextMenu = () => {
    setContextMenu(null)
  }

  const handleCreateNote = async () => {
    const now = new Date().toLocaleString('zh-CN')
    await createNote(`新建笔记 ${now}`, '')
  }

  const buildDeleteNoteMessage = (linkedNames: string[]): string => {
    if (linkedNames.length === 0) {
      return '删除这条笔记？此操作无法撤销。'
    }
    if (linkedNames.length === 1) {
      return `该笔记已导入知识库（「${linkedNames[0]}」）。删除笔记将同时从知识库中移除该条目，此操作无法撤销。\n\n确定删除吗？`
    }
    const preview = linkedNames.slice(0, 3).join('、')
    const extra = linkedNames.length > 3 ? ` 等共 ${linkedNames.length} 项` : ''
    return `该笔记已导入知识库：${preview}${extra}。删除笔记将同时从知识库中移除这些条目，此操作无法撤销。\n\n确定删除吗？`
  }

  const handleDeleteNote = async (id: string) => {
    const linkedNames = await listLinkedDocumentNames(id)
    const confirmed = window.confirm(buildDeleteNoteMessage(linkedNames))
    if (!confirmed) return
    await deleteNote(id)
  }

  const handleOpenContextMenu = (
    event: ReactMouseEvent,
    note: { id: string; title: string },
  ) => {
    event.preventDefault()
    event.stopPropagation()

    void loadFolders()

    const x = Math.min(event.clientX, window.innerWidth - 420)
    const y = Math.min(event.clientY, window.innerHeight - 280)

    setContextMenu({
      x,
      y,
      noteId: note.id,
      noteTitle: note.title || '无标题',
    })
  }

  const handleAddToKnowledge = async (folderId: string) => {
    if (!contextMenu) return

    const document = await createDocumentFromNote(contextMenu.noteId, folderId)

    if (document) {
      closeContextMenu()
    }
  }

  const submitRename = async () => {
    if (!renameDialog) return
    const nextTitle = renameDialog.title.trim()
    if (!nextTitle || nextTitle === renameDialog.originalTitle) {
      setRenameDialog(null)
      return
    }

    await renameNote(renameDialog.noteId, nextTitle)
    setRenameDialog(null)
  }

  useEffect(() => {
    if (!contextMenu) return

    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        closeContextMenu()
      }
    }

    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        closeContextMenu()
      }
    }

    document.addEventListener('mousedown', handleClickOutside)
    document.addEventListener('keydown', handleEscape)

    return () => {
      document.removeEventListener('mousedown', handleClickOutside)
      document.removeEventListener('keydown', handleEscape)
    }
  }, [contextMenu])

  const renderFolderOptions = (folders: FolderWithChildren[], depth = 0): ReactNode[] => {
    return folders.flatMap((folder) => {
      const node = (
        <button
          key={folder.id}
          type="button"
          onClick={() => void handleAddToKnowledge(folder.id)}
          className="flex w-full cursor-pointer items-center rounded-[5px] border-0 bg-transparent px-2.5 py-[7px] text-left text-[13px] text-[var(--on-surface)] transition-[background,color] duration-75 hover:bg-[var(--kb-hover)]"
          style={{ paddingLeft: 10 + depth * 14 }}
        >
          <span className="line-clamp-1">{folder.name}</span>
        </button>
      )

      if (folder.children.length === 0) return [node]
      return [node, ...renderFolderOptions(folder.children, depth + 1)]
    })
  }

  return (
    <>
      <div className="flex w-64 flex-col border-r border-[var(--kb-border)] bg-[color-mix(in_oklch,var(--surface-container),transparent_70%)] backdrop-blur-md supports-[backdrop-filter]:bg-[color-mix(in_oklch,var(--surface-container),transparent_78%)]">
        <div className="border-b border-[var(--kb-border)] p-3">
          <motion.button
            onClick={handleCreateNote}
            whileHover={prefersReducedMotion ? undefined : { scale: 1.015 }}
            whileTap={prefersReducedMotion ? undefined : { scale: 0.985 }}
            transition={itemTransition}
            className="no-drag flex w-full items-center justify-center gap-2 rounded-lg border border-[var(--kb-border)] bg-transparent px-3 py-2 text-sm font-medium text-[var(--on-surface)] transition-[background-color,border-color,color] duration-150 hover:border-[var(--kb-card-border-hover)] hover:bg-[var(--kb-hover)]"
          >
            <Plus size={16} />
            <span>新建笔记</span>
          </motion.button>
        </div>

        <div className="chat-sidebar-scroll flex-1 overflow-y-auto">
          {notes.length === 0 ? (
            <div className="p-4 text-center text-xs text-[var(--on-surface-variant)] opacity-60">
              暂无笔记
            </div>
          ) : (
            <div className="p-2">
              <AnimatePresence initial={false}>
                {notes.map((note) => {
                  const isActive = currentNoteId === note.id

                  return (
                    <motion.div
                      key={note.id}
                      layout
                      initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: -3, scale: 0.995 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -2, scale: 0.995 }}
                      transition={{
                        layout: layoutTransition,
                        opacity: itemTransition,
                        y: itemTransition,
                        scale: itemTransition,
                      }}
                      role="button"
                      tabIndex={0}
                      onClick={() => onSelectNote(note.id)}
                      onContextMenu={(event) => void handleOpenContextMenu(event, note)}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter' || event.key === ' ') {
                          event.preventDefault()
                          onSelectNote(note.id)
                        }
                      }}
                      className={`group no-drag relative mb-1 flex w-full box-border items-start gap-2 overflow-hidden rounded-lg border p-3 text-left transition-[background-color,border-color] duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--kb-accent)]/30 ${
                        isActive
                          ? 'border-transparent bg-transparent'
                          : 'border-transparent bg-transparent hover:border-[var(--kb-card-border-hover)] hover:bg-[var(--kb-hover)]'
                      }`}
                    >
                      {isActive && (
                        <motion.div
                          layoutId="active-note-bg"
                          className="pointer-events-none absolute inset-0 rounded-lg bg-[var(--kb-active)]"
                          transition={layoutTransition}
                        />
                      )}
                      <div className="relative z-10 min-w-0 flex-1">
                        <div className="line-clamp-1 text-sm font-medium text-[var(--on-surface)]">
                          {note.title || '无标题'}
                        </div>
                        <div className="mt-1 text-xs text-[var(--on-surface-variant)] opacity-60">
                          {formatDistance(note.updated_at, Date.now(), {
                            addSuffix: true,
                            locale: zhCN,
                          })}
                        </div>
                      </div>
                      <button
                        type="button"
                        aria-label={`删除 ${note.title || '无标题'}`}
                        onClick={(event) => {
                          event.stopPropagation()
                          void handleDeleteNote(note.id)
                        }}
                        className={`relative z-10 mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-transparent text-[var(--on-surface-variant)] transition-all hover:border-[var(--kb-card-border-hover)] hover:bg-[var(--kb-hover)] hover:text-[var(--on-surface)] focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--kb-accent)]/30 ${
                          isActive ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 group-focus-within:opacity-100'
                        }`}
                      >
                        <Trash2 size={14} />
                      </button>
                    </motion.div>
                  )
                })}
              </AnimatePresence>
            </div>
          )}
        </div>
      </div>

      {contextMenu && (
        <div
          ref={menuRef}
          className="fixed z-[1100] min-w-[180px] rounded-lg border border-[var(--kb-menu-border)] bg-[var(--kb-menu-bg)] p-1 shadow-[0_8px_32px_rgba(0,0,0,0.3),0_2px_8px_rgba(0,0,0,0.15)] [animation:menu-in_120ms_ease-out]"
          style={{ left: contextMenu.x, top: contextMenu.y }}
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            className="flex w-full cursor-pointer items-center gap-2 rounded-[5px] border-0 bg-transparent px-2.5 py-[7px] text-left text-[13px] text-[var(--on-surface)] transition-[background,color] duration-75 hover:bg-[var(--kb-hover)]"
            onClick={() => {
              setRenameDialog({
                noteId: contextMenu.noteId,
                originalTitle: contextMenu.noteTitle,
                title: contextMenu.noteTitle,
              })
              closeContextMenu()
            }}
          >
            <Edit2 size={14} />
            <span>重命名</span>
          </button>

          <div className="group/add-to-kb relative before:absolute before:top-0 before:left-full before:h-full before:w-2 before:content-['']">
            <button
              type="button"
              className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-[5px] border-0 bg-transparent px-2.5 py-[7px] text-left text-[13px] text-[var(--on-surface)] transition-[background,color] duration-75 hover:bg-[var(--kb-hover)]"
            >
              <span>添加到知识库</span>
              <ChevronRight size={14} className="opacity-70" />
            </button>

            <div className="pointer-events-none absolute top-[-4px] left-full z-[1101] ml-1 w-[220px] rounded-lg border border-[var(--kb-menu-border)] bg-[var(--kb-menu-bg)] p-1 opacity-0 shadow-[0_8px_32px_rgba(0,0,0,0.3),0_2px_8px_rgba(0,0,0,0.15)] transition-opacity duration-100 group-hover/add-to-kb:pointer-events-auto group-hover/add-to-kb:opacity-100">
              {folderTree.length === 0 ? (
                <div className="px-2.5 py-[7px] text-[12px] text-[var(--on-surface-variant)] opacity-70">
                  暂无文件夹
                </div>
              ) : (
                <div className="doiy-scrollbar max-h-72 overflow-y-auto">{renderFolderOptions(folderTree)}</div>
              )}
            </div>
          </div>

          <div className="mx-1.5 my-[3px] h-px bg-[var(--kb-border)]" />

          <button
            type="button"
            className="flex w-full cursor-pointer items-center gap-2 rounded-[5px] border-0 bg-transparent px-2.5 py-[7px] text-left text-[13px] text-[var(--kb-danger-fg)] transition-[background,color] duration-75 hover:bg-[var(--kb-danger-bg)]"
            onClick={() => {
              void handleDeleteNote(contextMenu.noteId)
              closeContextMenu()
            }}
          >
            <Trash2 size={14} />
            <span>删除</span>
          </button>
        </div>
      )}

      <KnowledgeModal
        open={!!renameDialog}
        title="重命名笔记"
        inputValue={renameDialog?.title ?? ''}
        inputPlaceholder="请输入新的笔记标题"
        onInputChange={(value) => setRenameDialog((prev) => (prev ? { ...prev, title: value } : prev))}
        onInputEnter={() => void submitRename()}
        confirmText="保存"
        onConfirm={() => void submitRename()}
        onCancel={() => setRenameDialog(null)}
      />
    </>
  )
}
