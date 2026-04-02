import {
  ArrowLeft,
  ArrowRight,
  Grid3x3,
  List,
  Search,
  Upload,
} from "lucide-react";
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
      <div className="relative flex items-center">
        <input
          ref={searchRef}
          type="text"
          className={`kb-search-input h-8 rounded-md border bg-transparent text-[13px] text-[var(--on-surface)] outline-none transition-all duration-200 ${
            searchExpanded
              ? "expanded w-[180px] border-[var(--kb-border)] bg-[var(--kb-card)] pr-2.5 pl-8"
              : "w-0 border-transparent p-0"
          }`}
          placeholder="搜索..."
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          onBlur={() => {
            if (!searchQuery) setSearchExpanded(false);
          }}
        />
        <Search
          size={16}
          className="kb-search-icon pointer-events-none absolute left-2 opacity-50 transition-opacity duration-150"
        />
        <button
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-transparent text-[var(--on-surface-variant)] transition-[background,color,transform] duration-[120ms] hover:bg-[var(--kb-hover)] hover:text-[var(--on-surface)] active:scale-95 disabled:cursor-default disabled:opacity-30"
          onClick={toggleSearch}
          aria-label="搜索"
          style={searchExpanded ? { position: "absolute", left: 0 } : undefined}
        >
          <Search size={16} className={searchExpanded ? "opacity-0" : ""} />
        </button>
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
