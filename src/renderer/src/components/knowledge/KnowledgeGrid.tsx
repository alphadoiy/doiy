import {
  FolderPlus,
  Upload,
  Pencil,
  Trash2,
  ExternalLink,
  FolderOpen,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { KnowledgeNode } from "./knowledgeData";
import KnowledgeCard from "./KnowledgeCard";

interface ContextMenuState {
  x: number;
  y: number;
  targetNode: KnowledgeNode | null;
}

interface KnowledgeGridProps {
  items: KnowledgeNode[];
  searchQuery: string;
  onNavigateInto: (node: KnowledgeNode) => void;
  onCreateFolder: () => void;
  onUpload: () => void;
}

export default function KnowledgeGrid({
  items,
  searchQuery,
  onNavigateInto,
  onCreateFolder,
  onUpload,
}: KnowledgeGridProps) {
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const gridRef = useRef<HTMLDivElement>(null);

  // Filter items by search query
  const filteredItems = useMemo(() => {
    if (!searchQuery.trim()) return items;
    const q = searchQuery.toLowerCase();
    return items.filter(
      (item) =>
        item.name.toLowerCase().includes(q) ||
        item.tag?.toLowerCase().includes(q),
    );
  }, [items, searchQuery]);

  // Close context menu on click outside or scroll
  useEffect(() => {
    if (!contextMenu) return;
    const close = () => setContextMenu(null);
    window.addEventListener("click", close);
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("click", close);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
    };
  }, [contextMenu]);

  // Right click on grid background
  const handleGridContextMenu = useCallback(
    (e: React.MouseEvent) => {
      // Only trigger if clicking the grid area itself, not a card
      if ((e.target as HTMLElement).closest(".kb-card")) return;
      e.preventDefault();
      setContextMenu({ x: e.clientX, y: e.clientY, targetNode: null });
    },
    [],
  );

  // Right click on a specific card
  const handleCardContextMenu = useCallback(
    (e: React.MouseEvent, node: KnowledgeNode) => {
      e.preventDefault();
      e.stopPropagation();
      setContextMenu({ x: e.clientX, y: e.clientY, targetNode: node });
    },
    [],
  );

  const handleDoubleClick = useCallback(
    (node: KnowledgeNode) => {
      if (node.type === "folder") {
        onNavigateInto(node);
      }
    },
    [onNavigateInto],
  );

  const renderContextMenu = () => {
    if (!contextMenu) return null;

    const isOnNode = contextMenu.targetNode !== null;
    const isFolder = contextMenu.targetNode?.type === "folder";

    // Ensure menu doesn't overflow viewport
    const x = Math.min(contextMenu.x, window.innerWidth - 200);
    const y = Math.min(contextMenu.y, window.innerHeight - 250);

    return (
      <div
        className="kb-context-menu"
        style={{ left: x, top: y }}
        onClick={(e) => e.stopPropagation()}
      >
        {isOnNode ? (
          <>
            {isFolder && (
              <button
                className="kb-context-menu-item"
                onClick={() => {
                  onNavigateInto(contextMenu.targetNode!);
                  setContextMenu(null);
                }}
              >
                <FolderOpen size={15} />
                打开
              </button>
            )}
            {!isFolder && (
              <button
                className="kb-context-menu-item"
                onClick={() => setContextMenu(null)}
              >
                <ExternalLink size={15} />
                打开
              </button>
            )}
            <button
              className="kb-context-menu-item"
              onClick={() => setContextMenu(null)}
            >
              <Pencil size={15} />
              重命名
            </button>
            <div className="kb-context-menu-divider" />
            <button
              className="kb-context-menu-item danger"
              onClick={() => setContextMenu(null)}
            >
              <Trash2 size={15} />
              删除
            </button>
          </>
        ) : (
          <>
            <button
              className="kb-context-menu-item"
              onClick={() => {
                onCreateFolder();
                setContextMenu(null);
              }}
            >
              <FolderPlus size={15} />
              新建文件夹
            </button>
            <button
              className="kb-context-menu-item"
              onClick={() => {
                onUpload();
                setContextMenu(null);
              }}
            >
              <Upload size={15} />
              上传文件
            </button>
          </>
        )}
      </div>
    );
  };

  if (filteredItems.length === 0) {
    return (
      <div
        ref={gridRef}
        className="kb-grid-area"
        onContextMenu={handleGridContextMenu}
      >
        <div className="kb-empty">
          <FolderOpen size={48} className="kb-empty-icon" />
          <div className="kb-empty-text">
            {searchQuery ? "没有找到匹配的内容" : "此文件夹为空"}
          </div>
        </div>
        {renderContextMenu()}
      </div>
    );
  }

  return (
    <div
      ref={gridRef}
      className="kb-grid-area"
      onContextMenu={handleGridContextMenu}
    >
      <div className="kb-grid">
        {filteredItems.map((item) => (
          <KnowledgeCard
            key={item.id}
            node={item}
            onDoubleClick={handleDoubleClick}
            onContextMenu={handleCardContextMenu}
          />
        ))}
      </div>
      {renderContextMenu()}
    </div>
  );
}
