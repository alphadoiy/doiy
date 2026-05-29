import {
  ArrowLeft,
  ArrowRight,
  ChevronDown,
  FileText,
  Grid3x3,
  RefreshCw,
  List,
  Link2,
  Search,
  Upload,
} from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { KNOWLEDGE_WIKI_SPECIAL_FOLDER_ID } from "@/shared/ipc";
import {
  useKnowledgeActionsStore,
  useKnowledgeStore,
  useNotesStore,
  buildBreadcrumb,
} from "../../store";
import KnowledgeModal from "./KnowledgeModal";

interface ImportFailure {
  id: string;
  title: string;
}

export default function KnowledgeToolbar() {
  const currentFolderId = useKnowledgeStore((s) => s.currentFolderId);
  const folderMap = useKnowledgeStore((s) => s.folderMap);
  const isWikiFolder = currentFolderId === KNOWLEDGE_WIKI_SPECIAL_FOLDER_ID;

  const breadcrumb = useMemo(
    () => buildBreadcrumb(currentFolderId, folderMap),
    [currentFolderId, folderMap],
  );

  const canGoBack = useKnowledgeStore((s) => s.historyIndex > 0);
  const canGoForward = useKnowledgeStore((s) => s.historyIndex < s.history.length - 1);
  const viewMode = useKnowledgeStore((s) => s.viewMode);
  const searchQuery = useKnowledgeStore((s) => s.searchQuery);
  const goBack = useKnowledgeActionsStore((s) => s.goBack);
  const goForward = useKnowledgeActionsStore((s) => s.goForward);
  const navigateTo = useKnowledgeActionsStore((s) => s.navigateTo);
  const setViewMode = useKnowledgeActionsStore((s) => s.setViewMode);
  const setSearchQuery = useKnowledgeActionsStore((s) => s.setSearchQuery);
  const uploadDocuments = useKnowledgeActionsStore((s) => s.uploadDocuments);
  const createDocumentFromNote = useKnowledgeActionsStore((s) => s.createDocumentFromNote);
  const createDocumentFromWebLink = useKnowledgeActionsStore((s) => s.createDocumentFromWebLink);
  const retryFailedWikiCleanup = useKnowledgeActionsStore((s) => s.retryFailedWikiCleanup);
  const setError = useKnowledgeActionsStore((s) => s.setError);
  const wikiCleanupRetryContext = useKnowledgeStore((s) => s.wikiCleanupRetryContext);

  const notes = useNotesStore((s) => s.notes);
  const notesLoading = useNotesStore((s) => s.isLoading);
  const loadNotes = useNotesStore((s) => s.loadNotes);

  const [searchExpanded, setSearchExpanded] = useState(false);
  const [importMenuOpen, setImportMenuOpen] = useState(false);
  const [importNotesModalOpen, setImportNotesModalOpen] = useState(false);
  const [importLinkModalOpen, setImportLinkModalOpen] = useState(false);
  const [webLinkInput, setWebLinkInput] = useState("");
  const [isImportingWebLink, setIsImportingWebLink] = useState(false);
  const [selectedNoteIds, setSelectedNoteIds] = useState<Set<string>>(new Set());
  const [isImportingNotes, setIsImportingNotes] = useState(false);
  const [importSummary, setImportSummary] = useState<string | null>(null);

  const searchRef = useRef<HTMLInputElement>(null);
  const importMenuRef = useRef<HTMLDivElement>(null);
  const prefersReducedMotion = useReducedMotion();

  const searchTransition = prefersReducedMotion
    ? { duration: 0 }
    : { duration: 0.26, ease: [0.22, 1, 0.36, 1] as const };

  const toggleSearch = useCallback(() => {
    setSearchExpanded((prev) => {
      if (!prev) {
        requestAnimationFrame(() => searchRef.current?.focus());
      } else {
        setSearchQuery("");
      }
      return !prev;
    });
  }, [setSearchQuery]);

  const closeImportNotesModal = useCallback(() => {
    if (isImportingNotes) return;
    setImportNotesModalOpen(false);
    setImportSummary(null);
    setSelectedNoteIds(new Set());
  }, [isImportingNotes]);

  const closeImportLinkModal = useCallback(() => {
    if (isImportingWebLink) return;
    setImportLinkModalOpen(false);
    setWebLinkInput("");
  }, [isImportingWebLink]);

  const openImportNotesModal = useCallback(async () => {
    setImportMenuOpen(false);
    if (!currentFolderId) {
      setError("请先创建并选择一个文件夹，然后再导入笔记。");
      return;
    }
    if (isWikiFolder) {
      setError("Wiki 特殊目录不支持导入笔记。");
      return;
    }
    setImportSummary(null);
    setSelectedNoteIds(new Set());
    setImportNotesModalOpen(true);
    await loadNotes();
  }, [currentFolderId, isWikiFolder, loadNotes, setError]);

  const importSelectedNotes = useCallback(async () => {
    if (!currentFolderId || isImportingNotes) return;

    const selectedNotes = notes.filter((note) => selectedNoteIds.has(note.id));
    if (selectedNotes.length === 0) return;

    setIsImportingNotes(true);
    setImportSummary(null);

    let cursor = 0;
    let successCount = 0;
    const failed: ImportFailure[] = [];
    const concurrency = Math.min(3, selectedNotes.length);

    const worker = async () => {
      while (true) {
        const index = cursor;
        cursor += 1;
        if (index >= selectedNotes.length) return;

        const note = selectedNotes[index];

        try {
          const document = await createDocumentFromNote(note.id, currentFolderId);
          if (document) {
            successCount += 1;
          } else {
            failed.push({ id: note.id, title: note.title });
          }
        } catch {
          failed.push({ id: note.id, title: note.title });
        }
      }
    };

    await Promise.all(Array.from({ length: concurrency }, () => worker()));
    setIsImportingNotes(false);

    if (failed.length === 0) {
      setImportNotesModalOpen(false);
      setSelectedNoteIds(new Set());
      setImportSummary(null);
      return;
    }

    const preview = failed.slice(0, 3).map((item) => item.title).join("、");
    setImportSummary(
      `已导入 ${successCount} 条，失败 ${failed.length} 条${preview ? `（${preview}${failed.length > 3 ? " 等" : ""}）` : ""}`,
    );
  }, [createDocumentFromNote, currentFolderId, isImportingNotes, notes, selectedNoteIds]);

  const importWebLink = useCallback(async () => {
    if (!currentFolderId || isImportingWebLink) return;
    const value = webLinkInput.trim();
    if (!value) {
      setError("请输入网页链接。");
      return;
    }

    setIsImportingWebLink(true);
    const document = await createDocumentFromWebLink(currentFolderId, value);
    setIsImportingWebLink(false);

    if (document) {
      setImportLinkModalOpen(false);
      setWebLinkInput("");
    }
  }, [createDocumentFromWebLink, currentFolderId, isImportingWebLink, setError, webLinkInput]);

  // Close search on Escape
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape" && searchExpanded) {
        setSearchExpanded(false);
        setSearchQuery("");
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [searchExpanded, setSearchQuery]);

  useEffect(() => {
    if (!importMenuOpen) return;

    const onPointerDown = (event: MouseEvent) => {
      if (importMenuRef.current && !importMenuRef.current.contains(event.target as Node)) {
        setImportMenuOpen(false);
      }
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setImportMenuOpen(false);
      }
    };

    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);

    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [importMenuOpen]);

  return (
    <>
      <div className="flex min-h-11 items-center gap-1.5 border-b border-[var(--kb-border)] px-4 py-2">
        {/* Navigation */}
        <button
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-transparent text-[var(--on-surface-variant)] transition-[background,color,transform] duration-[120ms] hover:bg-[var(--kb-hover)] hover:text-[var(--on-surface)] active:scale-95 disabled:cursor-default disabled:opacity-30"
          onClick={goBack}
          disabled={!canGoBack}
          aria-label="后退"
        >
          <ArrowLeft size={18} />
        </button>
        <button
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-transparent text-[var(--on-surface-variant)] transition-[background,color,transform] duration-[120ms] hover:bg-[var(--kb-hover)] hover:text-[var(--on-surface)] active:scale-95 disabled:cursor-default disabled:opacity-30"
          onClick={goForward}
          disabled={!canGoForward}
          aria-label="前进"
        >
          <ArrowRight size={18} />
        </button>

        {/* Breadcrumb */}
        <div className="flex min-w-0 flex-1 items-center gap-1 overflow-hidden text-[13px] text-[var(--on-surface-variant)]">
          {breadcrumb.map((item, i) => (
            <span key={item.id} style={{ display: "contents" }}>
              {i > 0 && <span className="shrink-0 text-xs opacity-40">›</span>}
              <span
                className={`rounded px-1 py-0.5 whitespace-nowrap transition-colors ${
                  i === breadcrumb.length - 1
                    ? "cursor-default font-medium text-[var(--on-surface)]"
                    : "cursor-pointer hover:bg-[var(--kb-hover)] hover:text-[var(--on-surface)]"
                }`}
                onClick={() => {
                  const isLast = i === breadcrumb.length - 1;
                  if (!isLast && item.id !== "__root__") {
                    navigateTo(item.id);
                  }
                }}
              >
                {item.label}
              </span>
            </span>
          ))}
        </div>

        {/* Search */}
        <div className="kb-search-wrapper relative flex items-center">
          <motion.div
            className="relative flex h-8 items-center overflow-hidden"
            initial={false}
            animate={{ width: searchExpanded ? 180 : 32 }}
            transition={searchTransition}
          >
            <AnimatePresence initial={false}>
              {searchExpanded && (
                <motion.div
                  key="search-input-shell"
                  className="absolute inset-0"
                  initial={prefersReducedMotion ? false : { opacity: 0, scale: 0.98 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, scale: 0.985 }}
                  transition={searchTransition}
                >
                  <input
                    ref={searchRef}
                    type="text"
                    className="kb-search-input expanded h-8 w-full rounded-md border border-[var(--kb-border)] bg-[var(--kb-card)] pr-2.5 pl-8 text-[13px] text-[var(--on-surface)] outline-none"
                    placeholder="搜索..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    onBlur={() => {
                      if (!searchQuery) setSearchExpanded(false);
                    }}
                  />
                  <motion.div
                    className="pointer-events-none absolute inset-y-0 left-2 flex items-center"
                    initial={prefersReducedMotion ? false : { opacity: 0, x: -4 }}
                    animate={{ opacity: 0.58, x: 0 }}
                    exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, x: -3 }}
                    transition={searchTransition}
                  >
                    <Search size={16} className="kb-search-icon" />
                  </motion.div>
                </motion.div>
              )}
            </AnimatePresence>

            <motion.button
              className="absolute left-0 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-transparent text-[var(--on-surface-variant)] transition-[background,color,transform] duration-[120ms] hover:bg-[var(--kb-hover)] hover:text-[var(--on-surface)] active:scale-95 disabled:cursor-default disabled:opacity-30"
              onClick={toggleSearch}
              aria-label="搜索"
              whileHover={prefersReducedMotion ? undefined : { scale: 1.03 }}
              whileTap={prefersReducedMotion ? undefined : { scale: 0.94 }}
            >
              <AnimatePresence initial={false} mode="wait">
                {!searchExpanded && (
                  <motion.span
                    key="search-trigger-icon"
                    className="flex items-center justify-center"
                    initial={prefersReducedMotion ? false : { opacity: 0, scale: 0.9 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.9 }}
                    transition={searchTransition}
                  >
                    <Search size={16} />
                  </motion.span>
                )}
              </AnimatePresence>
            </motion.button>
          </motion.div>
        </div>

        <div className="mx-1 h-5 w-px shrink-0 bg-[var(--kb-border)]" />

        {isWikiFolder && wikiCleanupRetryContext && (
          <button
            className="inline-flex h-8 shrink-0 items-center justify-center gap-1 rounded-md bg-transparent px-2.5 text-[13px] text-[var(--on-surface-variant)] transition-[background,color,transform] duration-[120ms] hover:bg-[var(--kb-hover)] hover:text-[var(--on-surface)] active:scale-95"
            onClick={() => {
              void retryFailedWikiCleanup();
            }}
            aria-label="重试同步 Wiki"
            title={`重试同步 Wiki${wikiCleanupRetryContext.reason ? `：${wikiCleanupRetryContext.reason}` : ""}`}
          >
            <RefreshCw size={15} />
            <span>同步 Wiki</span>
          </button>
        )}

        {!isWikiFolder && (
          <>
            <button
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-transparent text-[var(--on-surface-variant)] transition-[background,color,transform] duration-[120ms] hover:bg-[var(--kb-hover)] hover:text-[var(--on-surface)] active:scale-95 disabled:cursor-default disabled:opacity-30"
              onClick={() => setViewMode(viewMode === "grid" ? "list" : "grid")}
              aria-label={viewMode === "grid" ? "列表视图" : "网格视图"}
            >
              {viewMode === "grid" ? <List size={16} /> : <Grid3x3 size={16} />}
            </button>

            <div className="relative" ref={importMenuRef}>
              <button
                className="inline-flex h-8 shrink-0 items-center justify-center gap-1 rounded-md bg-transparent px-2.5 text-[13px] text-[var(--on-surface-variant)] transition-[background,color,transform] duration-[120ms] hover:bg-[var(--kb-hover)] hover:text-[var(--on-surface)] active:scale-95"
                onClick={() => setImportMenuOpen((prev) => !prev)}
                aria-label="导入"
              >
                <Upload size={15} />
                <span>导入</span>
                <ChevronDown size={14} className={importMenuOpen ? "rotate-180 transition-transform" : "transition-transform"} />
              </button>

              {importMenuOpen && (
                <div className="absolute right-0 top-full z-[1100] mt-1.5 w-36 rounded-lg border border-[var(--kb-menu-border)] bg-[var(--kb-menu-bg)] p-1 shadow-[0_8px_24px_rgba(0,0,0,0.2)] backdrop-blur-[20px] backdrop-saturate-[1.3]">
                  <button
                    type="button"
                    className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-[13px] text-[var(--on-surface)] transition-colors hover:bg-[var(--kb-hover)]"
                    onClick={() => {
                      setImportMenuOpen(false);
                      if (!currentFolderId) {
                        setError("请先创建并选择一个文件夹，然后再上传文件。");
                        return;
                      }
                      uploadDocuments();
                    }}
                  >
                    <Upload size={14} />
                    <span>导入文件</span>
                  </button>
                  <button
                    type="button"
                    className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-[13px] text-[var(--on-surface)] transition-colors hover:bg-[var(--kb-hover)]"
                    onClick={() => {
                      setImportMenuOpen(false);
                      if (!currentFolderId) {
                        setError("请先创建并选择一个文件夹，然后再导入网页链接。");
                        return;
                      }
                      setWebLinkInput("");
                      setImportLinkModalOpen(true);
                    }}
                  >
                    <Link2 size={14} />
                    <span>导入网页链接</span>
                  </button>
                  <button
                    type="button"
                    className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-[13px] text-[var(--on-surface)] transition-colors hover:bg-[var(--kb-hover)]"
                    onClick={() => {
                      void openImportNotesModal();
                    }}
                  >
                    <FileText size={14} />
                    <span>导入笔记</span>
                  </button>
                </div>
              )}
            </div>
          </>
        )}
      </div>

      <KnowledgeModal
        open={importLinkModalOpen}
        title="导入网页链接"
        description="输入网页 URL 后，将生成与其他知识卡片一致的网页文档卡片。Twitter/X 链接暂未支持。"
        inputValue={webLinkInput}
        inputPlaceholder="https://example.com/article"
        onInputChange={setWebLinkInput}
        onInputEnter={() => {
          void importWebLink();
        }}
        confirmText="导入"
        confirmDisabled={!webLinkInput.trim()}
        confirmLoading={isImportingWebLink}
        onConfirm={() => {
          void importWebLink();
        }}
        onCancel={closeImportLinkModal}
      />

      <KnowledgeModal
        open={importNotesModalOpen}
        title="导入笔记到当前文件夹"
        description="可多选笔记，导入后会在当前知识库文件夹中生成笔记文档。"
        content={
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs text-[var(--on-surface-variant)]">
              <span>已选 {selectedNoteIds.size} 条</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  className="rounded px-1.5 py-0.5 transition-colors hover:bg-[var(--kb-hover)]"
                  onClick={() => setSelectedNoteIds(new Set(notes.map((note) => note.id)))}
                  disabled={notes.length === 0 || isImportingNotes || notesLoading}
                >
                  全选
                </button>
                <button
                  type="button"
                  className="rounded px-1.5 py-0.5 transition-colors hover:bg-[var(--kb-hover)]"
                  onClick={() => setSelectedNoteIds(new Set())}
                  disabled={selectedNoteIds.size === 0 || isImportingNotes}
                >
                  清空
                </button>
              </div>
            </div>

            <div className="doiy-scrollbar max-h-72 overflow-y-auto rounded-lg border border-[var(--kb-border)] bg-[var(--kb-card)] p-1">
              {notesLoading ? (
                <div className="px-2 py-6 text-center text-xs text-[var(--on-surface-variant)]">加载笔记中...</div>
              ) : notes.length === 0 ? (
                <div className="px-2 py-6 text-center text-xs text-[var(--on-surface-variant)]">暂无可导入笔记</div>
              ) : (
                notes.map((note) => {
                  const checked = selectedNoteIds.has(note.id);
                  return (
                    <label
                      key={note.id}
                      className="flex cursor-pointer items-start gap-2 rounded-md px-2 py-2 text-[13px] text-[var(--on-surface)] transition-colors hover:bg-[var(--kb-hover)]"
                    >
                      <input
                        type="checkbox"
                        className="mt-0.5"
                        checked={checked}
                        onChange={() => {
                          setSelectedNoteIds((prev) => {
                            const next = new Set(prev);
                            if (next.has(note.id)) {
                              next.delete(note.id);
                            } else {
                              next.add(note.id);
                            }
                            return next;
                          });
                        }}
                        disabled={isImportingNotes}
                      />
                      <span className="min-w-0 flex-1 truncate">{note.title || "无标题"}</span>
                    </label>
                  );
                })
              )}
            </div>

            {importSummary && (
              <div className="rounded-md border border-[var(--kb-border)] bg-[var(--kb-hover)] px-2 py-1.5 text-xs text-[var(--on-surface-variant)]">
                {importSummary}
              </div>
            )}
          </div>
        }
        confirmText={`导入所选（${selectedNoteIds.size}）`}
        confirmDisabled={selectedNoteIds.size === 0 || notesLoading}
        confirmLoading={isImportingNotes}
        maxWidthClassName="max-w-[560px]"
        onConfirm={() => {
          void importSelectedNotes();
        }}
        onCancel={closeImportNotesModal}
      />
    </>
  );
}
