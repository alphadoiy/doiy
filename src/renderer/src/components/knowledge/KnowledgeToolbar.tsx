import {
  ArrowLeft,
  ArrowRight,
  Grid3x3,
  List,
  Search,
  Upload,
} from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useKnowledgeStore, buildBreadcrumb } from "../../store";

export default function KnowledgeToolbar() {
  const currentFolderId = useKnowledgeStore((s) => s.currentFolderId);
  const folderMap = useKnowledgeStore((s) => s.folderMap);

  const breadcrumb = useMemo(
    () => buildBreadcrumb(currentFolderId, folderMap),
    [currentFolderId, folderMap],
  );

  const canGoBack = useKnowledgeStore((s) => s.historyIndex > 0);
  const canGoForward = useKnowledgeStore(
    (s) => s.historyIndex < s.history.length - 1,
  );
  const viewMode = useKnowledgeStore((s) => s.viewMode);
  const searchQuery = useKnowledgeStore((s) => s.searchQuery);
  const goBack = useKnowledgeStore((s) => s.goBack);
  const goForward = useKnowledgeStore((s) => s.goForward);
  const navigateTo = useKnowledgeStore((s) => s.navigateTo);
  const setViewMode = useKnowledgeStore((s) => s.setViewMode);
  const setSearchQuery = useKnowledgeStore((s) => s.setSearchQuery);
  const uploadDocuments = useKnowledgeStore((s) => s.uploadDocuments);
  const setError = useKnowledgeStore((s) => s.setError);

  const [searchExpanded, setSearchExpanded] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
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

  return (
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

      {/* View mode toggle */}
      <button
        className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-transparent text-[var(--on-surface-variant)] transition-[background,color,transform] duration-[120ms] hover:bg-[var(--kb-hover)] hover:text-[var(--on-surface)] active:scale-95 disabled:cursor-default disabled:opacity-30"
        onClick={() => setViewMode(viewMode === "grid" ? "list" : "grid")}
        aria-label={viewMode === "grid" ? "列表视图" : "网格视图"}
      >
        {viewMode === "grid" ? <List size={16} /> : <Grid3x3 size={16} />}
      </button>

      {/* Upload */}
      <button
        className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-transparent text-[var(--on-surface-variant)] transition-[background,color,transform] duration-[120ms] hover:bg-[var(--kb-hover)] hover:text-[var(--on-surface)] active:scale-95 disabled:cursor-default disabled:opacity-30"
        onClick={() => {
          if (!currentFolderId) {
            setError("请先创建并选择一个文件夹，然后再上传文件。");
            return;
          }
          uploadDocuments();
        }}
        aria-label="上传文件"
      >
        <Upload size={16} />
      </button>
    </div>
  );
}
