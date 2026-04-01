import { ChevronRight, Folder, FolderOpen, Plus } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import {
  useKnowledgeStore,
  selectCurrentFolderId,
  selectFolderTree,
  type FolderWithChildren,
} from "../../store/useKnowledgeStore";
import KnowledgeTreeContextMenu from "./KnowledgeTreeContextMenu";
import KnowledgeModal from "./KnowledgeModal";

interface ContextMenuState {
  x: number;
  y: number;
  context:
    | { type: "folder"; folderId: string; folderName: string }
    | { type: "blank" };
}

export default function KnowledgeTree() {
  const currentFolderId = useKnowledgeStore(selectCurrentFolderId);
  const folderTree = useKnowledgeStore(selectFolderTree);
  const navigateTo = useKnowledgeStore((s) => s.navigateTo);
  const createFolder = useKnowledgeStore((s) => s.createFolder);
  const renameFolder = useKnowledgeStore((s) => s.renameFolder);
  const deleteFolder = useKnowledgeStore((s) => s.deleteFolder);

  // Local UI state: which folder nodes are expanded in the tree
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set());
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(
    null,
  );
  const [createDialog, setCreateDialog] = useState<{
    parentId: string | null;
    name: string;
  } | null>(null);
  const [renameDialog, setRenameDialog] = useState<{
    folderId: string;
    currentName: string;
    name: string;
  } | null>(null);
  const [deleteDialog, setDeleteDialog] = useState<{
    folderId: string;
    folderName: string;
  } | null>(null);

  // Expand all root folders by default when data loads
  useEffect(() => {
    if (folderTree.length > 0 && expandedIds.size === 0) {
      const ids = new Set<string>();
      for (const folder of folderTree) {
        ids.add(folder.id);
      }
      setExpandedIds(ids);
    }
  }, [folderTree, expandedIds.size]);

  const toggleExpand = useCallback((id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const handleCreateFolderClick = useCallback(
    async (parentId: string | null) => {
      setCreateDialog({ parentId, name: "" });
    },
    [],
  );

  const handleRenameFolder = useCallback(
    async (folderId: string, currentName: string) => {
      setRenameDialog({ folderId, currentName, name: currentName });
    },
    [],
  );

  const handleDeleteFolder = useCallback(
    async (folderId: string, folderName: string) => {
      setDeleteDialog({ folderId, folderName });
    },
    [],
  );

  const submitCreateDialog = useCallback(async () => {
    if (!createDialog) return;
    const name = createDialog.name.trim();
    if (!name) return;
    await createFolder(name, createDialog.parentId);
    setCreateDialog(null);
  }, [createDialog, createFolder]);

  const submitRenameDialog = useCallback(async () => {
    if (!renameDialog) return;
    const newName = renameDialog.name.trim();
    if (!newName || newName === renameDialog.currentName) return;
    await renameFolder(renameDialog.folderId, newName);
    setRenameDialog(null);
  }, [renameDialog, renameFolder]);

  const submitDeleteDialog = useCallback(async () => {
    if (!deleteDialog) return;
    await deleteFolder(deleteDialog.folderId);
    setDeleteDialog(null);
  }, [deleteDialog, deleteFolder]);

  const handleNodeContextMenu = useCallback(
    (e: React.MouseEvent, node: FolderWithChildren) => {
      e.preventDefault();
      e.stopPropagation();
      setContextMenu({
        x: e.clientX,
        y: e.clientY,
        context: {
          type: "folder",
          folderId: node.id,
          folderName: node.name,
        },
      });
    },
    [],
  );

  const handleBlankContextMenu = useCallback((e: React.MouseEvent) => {
    // Only trigger if the click is on the container itself, not on child nodes
    if (e.target === e.currentTarget) {
      e.preventDefault();
      setContextMenu({
        x: e.clientX,
        y: e.clientY,
        context: { type: "blank" },
      });
    }
  }, []);

  const renderNode = (node: FolderWithChildren, depth: number) => {
    const isExpanded = expandedIds.has(node.id);
    const isActive = currentFolderId === node.id;
    const hasChildren = node.children && node.children.length > 0;

    return (
      <div key={node.id}>
        <div
          className={`kb-tree-node ${isActive ? "active" : ""}`}
          style={{ paddingLeft: 12 + depth * 16 }}
          onClick={() => {
            navigateTo(node.id);
            if (!isExpanded && hasChildren) toggleExpand(node.id);
          }}
          onContextMenu={(e) => handleNodeContextMenu(e, node)}
        >
          <span
            className={`kb-tree-chevron ${isExpanded ? "expanded" : ""} ${!hasChildren ? "invisible" : ""}`}
            onClick={(e) => {
              e.stopPropagation();
              if (hasChildren) toggleExpand(node.id);
            }}
          >
            <ChevronRight size={14} />
          </span>

          <span className="kb-tree-icon">
            {isExpanded && hasChildren ? (
              <FolderOpen size={16} />
            ) : (
              <Folder size={16} />
            )}
          </span>

          <span className="kb-tree-label">{node.name}</span>

          <button
            className="kb-tree-add-btn"
            onClick={(e) => {
              e.stopPropagation();
              handleCreateFolderClick(node.id);
            }}
            aria-label="创建子文件夹"
          >
            <Plus size={14} />
          </button>
        </div>

        {isExpanded && hasChildren && (
          <div className="kb-tree-children">
            {node.children.map((child) => renderNode(child, depth + 1))}
          </div>
        )}
      </div>
    );
  };

  return (
    <nav
      className="kb-tree"
      aria-label="知识库目录"
      onContextMenu={handleBlankContextMenu}
    >
      <div className="kb-tree-section">
        <div className="kb-tree-section-label">
          <span>知识库</span>
          <button
            className="kb-tree-section-add"
            onClick={() => handleCreateFolderClick(null)}
            aria-label="新建根文件夹"
          >
            <Plus size={14} />
          </button>
        </div>
        {folderTree.length === 0 ? (
          <div className="kb-tree-empty">暂无文件夹</div>
        ) : (
          folderTree.map((node) => renderNode(node, 0))
        )}
      </div>

      {contextMenu && (
        <KnowledgeTreeContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          context={contextMenu.context}
          onClose={() => setContextMenu(null)}
          onCreateSubFolder={handleCreateFolderClick}
          onCreateRootFolder={() => handleCreateFolderClick(null)}
          onRename={handleRenameFolder}
          onDelete={handleDeleteFolder}
        />
      )}

      <KnowledgeModal
        open={!!createDialog}
        title="新建文件夹"
        inputValue={createDialog?.name ?? ""}
        inputPlaceholder="请输入文件夹名称"
        onInputChange={(value) =>
          setCreateDialog((prev) => (prev ? { ...prev, name: value } : prev))
        }
        onInputEnter={() => void submitCreateDialog()}
        confirmText="创建"
        onConfirm={() => void submitCreateDialog()}
        onCancel={() => setCreateDialog(null)}
      />

      <KnowledgeModal
        open={!!renameDialog}
        title="重命名文件夹"
        inputValue={renameDialog?.name ?? ""}
        inputPlaceholder="请输入新的文件夹名称"
        onInputChange={(value) =>
          setRenameDialog((prev) => (prev ? { ...prev, name: value } : prev))
        }
        onInputEnter={() => void submitRenameDialog()}
        confirmText="保存"
        onConfirm={() => void submitRenameDialog()}
        onCancel={() => setRenameDialog(null)}
      />

      <KnowledgeModal
        open={!!deleteDialog}
        title="删除文件夹"
        description={
          <>
            确定要删除文件夹「{deleteDialog?.folderName ?? ""}」吗？
            <br />
            此操作将同时删除文件夹内的所有内容，且无法撤销。
          </>
        }
        confirmText="删除"
        confirmVariant="danger"
        onConfirm={() => void submitDeleteDialog()}
        onCancel={() => setDeleteDialog(null)}
      />
    </nav>
  );
}
