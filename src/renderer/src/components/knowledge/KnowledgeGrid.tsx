import {
  FolderPlus,
  Upload,
  Pencil,
  Trash2,
  ExternalLink,
  FolderOpen,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  useKnowledgeStore,
  selectSearchQuery,
  selectIsLoading,
  findChildrenFolders,
  type Folder,
  type Document,
} from "../../store/useKnowledgeStore";
import KnowledgeCard, { type CardItem } from "./KnowledgeCard";

interface ContextMenuState {
  x: number;
  y: number;
  targetItem: CardItem | null;
}

export default function KnowledgeGrid() {
  const folderTree = useKnowledgeStore((s) => s.folderTree);
  const documents = useKnowledgeStore((s) => s.documents);
  const currentFolderId = useKnowledgeStore((s) => s.currentFolderId);

  const items = useMemo(() => {
    const result: Array<{ type: "folder"; data: Folder } | { type: "document"; data: Document }> = [];

    const subfolders = findChildrenFolders(folderTree, currentFolderId);
    for (const folder of subfolders) {
      result.push({ type: "folder", data: folder });
    }

    for (const doc of documents) {
      result.push({ type: "document", data: doc });
    }

    return result;
  }, [folderTree, documents, currentFolderId]);
  const searchQuery = useKnowledgeStore(selectSearchQuery);
  const isLoading = useKnowledgeStore(selectIsLoading);
  const navigateTo = useKnowledgeStore((s) => s.navigateTo);
  const createFolder = useKnowledgeStore((s) => s.createFolder);
  const uploadDocuments = useKnowledgeStore((s) => s.uploadDocuments);
  const deleteFolder = useKnowledgeStore((s) => s.deleteFolder);
  const deleteDocument = useKnowledgeStore((s) => s.deleteDocument);
  const loadFolders = useKnowledgeStore((s) => s.loadFolders);

  // Local UI state
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const gridRef = useRef<HTMLDivElement>(null);

  // Load data on mount
  useEffect(() => {
    loadFolders();
  }, [loadFolders]);

  // Filter items by search query
  const filteredItems = useMemo(() => {
    if (!searchQuery.trim()) return items;
    const q = searchQuery.toLowerCase();
    return items.filter((item) => {
      if (item.type === "folder") {
        return item.data.name.toLowerCase().includes(q);
      }
      return item.data.originalName.toLowerCase().includes(q);
    });
  }, [items, searchQuery]);

  // Close context menu on click outside, scroll, or resize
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

  // Right-click on grid background (not on a card)
  const handleGridContextMenu = useCallback((e: React.MouseEvent) => {
    if ((e.target as HTMLElement).closest(".kb-card")) return;
    e.preventDefault();
    setContextMenu({ x: e.clientX, y: e.clientY, targetItem: null });
  }, []);

  // Right-click on a specific card
  const handleCardContextMenu = useCallback(
    (e: React.MouseEvent, item: CardItem) => {
      e.preventDefault();
      e.stopPropagation();
      setContextMenu({ x: e.clientX, y: e.clientY, targetItem: item });
    },
    [],
  );

  const handleDoubleClick = useCallback(
    (item: CardItem) => {
      if (item.type === "folder") {
        navigateTo(item.data.id);
      }
      // TODO: Open document preview for files
    },
    [navigateTo],
  );

  // Drag and drop handlers
  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(true);
  }, []);

  const handleDragLeave = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    // Only set false if leaving the grid area entirely
    const rect = gridRef.current?.getBoundingClientRect();
    if (rect) {
      const { clientX, clientY } = e;
      if (
        clientX < rect.left ||
        clientX > rect.right ||
        clientY < rect.top ||
        clientY > rect.bottom
      ) {
        setIsDragging(false);
      }
    }
  }, []);

  const handleDrop = useCallback(
    async (e: React.DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      setIsDragging(false);

      const files = Array.from(e.dataTransfer.files);
      const supportedFiles = files.filter((f) => {
        const ext = f.name.toLowerCase();
        return ext.endsWith(".pdf") || ext.endsWith(".md") || ext.endsWith(".markdown");
      });

      if (supportedFiles.length === 0) {
        console.warn("[KnowledgeGrid] No supported files dropped");
        return;
      }

      // Get file paths - note: in Electron, we can access path
      const filePaths = supportedFiles.map((f) => (f as File & { path: string }).path);
      const uploadFromPaths = useKnowledgeStore.getState().uploadFromPaths;
      await uploadFromPaths(filePaths);
    },
    [],
  );

  const handleCreateFolderClick = useCallback(async () => {
    const name = prompt("请输入文件夹名称：");
    if (name?.trim()) {
      await createFolder(name.trim());
    }
    setContextMenu(null);
  }, [createFolder]);

  const handleDeleteClick = useCallback(async () => {
    if (!contextMenu?.targetItem) return;

    const item = contextMenu.targetItem;
    const confirmMsg =
      item.type === "folder"
        ? `确定要删除文件夹「${item.data.name}」及其所有内容吗？`
        : `确定要删除文件「${item.data.originalName}」吗？`;

    if (confirm(confirmMsg)) {
      if (item.type === "folder") {
        await deleteFolder(item.data.id);
      } else {
        await deleteDocument(item.data.id);
      }
    }
    setContextMenu(null);
  }, [contextMenu, deleteFolder, deleteDocument]);

  const renderContextMenu = () => {
    if (!contextMenu) return null;

    const isOnItem = contextMenu.targetItem !== null;
    const isFolder = contextMenu.targetItem?.type === "folder";

    // Keep menu within viewport bounds
    const x = Math.min(contextMenu.x, window.innerWidth - 200);
    const y = Math.min(contextMenu.y, window.innerHeight - 250);

    return (
      <div
        className="kb-context-menu"
        style={{ left: x, top: y }}
        onClick={(e) => e.stopPropagation()}
      >
        {isOnItem ? (
          <>
            {isFolder && (
              <button
                className="kb-context-menu-item"
                onClick={() => {
                  navigateTo(contextMenu.targetItem!.data.id);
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
              onClick={handleDeleteClick}
            >
              <Trash2 size={15} />
              删除
            </button>
          </>
        ) : (
          <>
            <button
              className="kb-context-menu-item"
              onClick={handleCreateFolderClick}
            >
              <FolderPlus size={15} />
              新建文件夹
            </button>
            <button
              className="kb-context-menu-item"
              onClick={() => {
                uploadDocuments();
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

  if (isLoading && filteredItems.length === 0) {
    return (
      <div ref={gridRef} className="kb-grid-area">
        <div className="kb-empty">
          <div className="kb-empty-text">加载中...</div>
        </div>
      </div>
    );
  }

  if (filteredItems.length === 0) {
    return (
      <div
        ref={gridRef}
        className={`kb-grid-area ${isDragging ? "dragging" : ""}`}
        onContextMenu={handleGridContextMenu}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
      >
        <div className="kb-empty">
          <FolderOpen size={48} className="kb-empty-icon" />
          <div className="kb-empty-text">
            {searchQuery ? "没有找到匹配的内容" : "此文件夹为空"}
          </div>
          <div className="kb-empty-hint">
            拖拽 PDF 或 Markdown 文件到此处上传
          </div>
        </div>
        {isDragging && (
          <div className="kb-drop-overlay">
            <Upload size={48} />
            <span>释放以上传文件</span>
          </div>
        )}
        {renderContextMenu()}
      </div>
    );
  }

  return (
    <div
      ref={gridRef}
      className={`kb-grid-area ${isDragging ? "dragging" : ""}`}
      onContextMenu={handleGridContextMenu}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      <div className="kb-grid">
        {filteredItems.map((item) => (
          <KnowledgeCard
            key={item.type === "folder" ? `f-${item.data.id}` : `d-${item.data.id}`}
            item={item}
            onDoubleClick={handleDoubleClick}
            onContextMenu={handleCardContextMenu}
          />
        ))}
      </div>
      {isDragging && (
        <div className="kb-drop-overlay">
          <Upload size={48} />
          <span>释放以上传文件</span>
        </div>
      )}
      {renderContextMenu()}
    </div>
  );
}
