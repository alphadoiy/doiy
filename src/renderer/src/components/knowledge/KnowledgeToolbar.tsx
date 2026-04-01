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
        setTimeout(() => searchRef.current?.focus(), 50);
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
    <div className="kb-toolbar">
      {/* Navigation */}
      <button
        className="kb-toolbar-btn"
        onClick={goBack}
        disabled={!canGoBack}
        aria-label="后退"
      >
        <ArrowLeft size={18} />
      </button>
      <button
        className="kb-toolbar-btn"
        onClick={goForward}
        disabled={!canGoForward}
        aria-label="前进"
      >
        <ArrowRight size={18} />
      </button>

      {/* Breadcrumb */}
      <div className="kb-breadcrumb">
        {breadcrumb.map((item, i) => (
          <span key={item.id} style={{ display: "contents" }}>
            {i > 0 && <span className="kb-breadcrumb-sep">›</span>}
            <span
              className={`kb-breadcrumb-item ${i === breadcrumb.length - 1 ? "current" : ""}`}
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
      <div className="kb-search-wrapper">
        <input
          ref={searchRef}
          type="text"
          className={`kb-search-input ${searchExpanded ? "expanded" : ""}`}
          placeholder="搜索..."
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          onBlur={() => {
            if (!searchQuery) setSearchExpanded(false);
          }}
        />
        <button
          className="kb-toolbar-btn"
          onClick={toggleSearch}
          aria-label="搜索"
          style={searchExpanded ? { position: "absolute", left: 0 } : {}}
        >
          <Search size={16} />
        </button>
      </div>

      <div className="kb-toolbar-divider" />

      {/* View mode toggle */}
      <button
        className="kb-toolbar-btn"
        onClick={() => setViewMode(viewMode === "grid" ? "list" : "grid")}
        aria-label={viewMode === "grid" ? "列表视图" : "网格视图"}
      >
        {viewMode === "grid" ? <List size={16} /> : <Grid3x3 size={16} />}
      </button>

      {/* Upload */}
      <button
        className="kb-toolbar-btn"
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
