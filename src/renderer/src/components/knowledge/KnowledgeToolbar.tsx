import {
  ArrowLeft,
  ArrowRight,
  Grid3x3,
  List,
  Search,
  Upload,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

export type ViewMode = "grid" | "list";

interface KnowledgeToolbarProps {
  breadcrumb: { id: string; label: string }[];
  canGoBack: boolean;
  canGoForward: boolean;
  viewMode: ViewMode;
  searchQuery: string;
  onGoBack: () => void;
  onGoForward: () => void;
  onBreadcrumbClick: (nodeId: string) => void;
  onViewModeChange: (mode: ViewMode) => void;
  onSearchChange: (query: string) => void;
  onUpload: () => void;
}

export default function KnowledgeToolbar({
  breadcrumb,
  canGoBack,
  canGoForward,
  viewMode,
  searchQuery,
  onGoBack,
  onGoForward,
  onBreadcrumbClick,
  onViewModeChange,
  onSearchChange,
  onUpload,
}: KnowledgeToolbarProps) {
  const [searchExpanded, setSearchExpanded] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);

  const toggleSearch = useCallback(() => {
    setSearchExpanded((prev) => {
      if (!prev) {
        setTimeout(() => searchRef.current?.focus(), 50);
      } else {
        onSearchChange("");
      }
      return !prev;
    });
  }, [onSearchChange]);

  // Close search on Escape
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape" && searchExpanded) {
        setSearchExpanded(false);
        onSearchChange("");
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [searchExpanded, onSearchChange]);

  return (
    <div className="kb-toolbar">
      {/* Navigation */}
      <button
        className="kb-toolbar-btn"
        onClick={onGoBack}
        disabled={!canGoBack}
        aria-label="后退"
      >
        <ArrowLeft size={18} />
      </button>
      <button
        className="kb-toolbar-btn"
        onClick={onGoForward}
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
                if (i < breadcrumb.length - 1) onBreadcrumbClick(item.id);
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
          onChange={(e) => onSearchChange(e.target.value)}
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
        onClick={() => onViewModeChange(viewMode === "grid" ? "list" : "grid")}
        aria-label={viewMode === "grid" ? "列表视图" : "网格视图"}
      >
        {viewMode === "grid" ? <List size={16} /> : <Grid3x3 size={16} />}
      </button>

      {/* Upload */}
      <button className="kb-toolbar-btn" onClick={onUpload} aria-label="上传文件">
        <Upload size={16} />
      </button>
    </div>
  );
}
