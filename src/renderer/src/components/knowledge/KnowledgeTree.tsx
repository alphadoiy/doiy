import { ChevronRight, Folder, FolderOpen, Plus } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import {
  useKnowledgeActionsStore,
  useKnowledgeDataStore,
  useKnowledgeNavigationStore,
  type FolderWithChildren,
} from "../../store";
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
  const currentFolderId = useKnowledgeNavigationStore((s) => s.currentFolderId);
  const folderTree = useKnowledgeDataStore((s) => s.folderTree);
  const navigateTo = useKnowledgeActionsStore((s) => s.navigateTo);
  const createFolder = useKnowledgeActionsStore((s) => s.createFolder);
  const renameFolder = useKnowledgeActionsStore((s) => s.renameFolder);
  const deleteFolder = useKnowledgeActionsStore((s) => s.deleteFolder);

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
          className={`kb-tree-node group relative mx-2 my-px flex cursor-pointer select-none items-center gap-1.5 rounded-md px-3 py-1.5 text-[13px] text-[var(--on-surface-variant)] transition-[background,color] duration-[140ms] hover:bg-[var(--kb-hover)] hover:text-[var(--on-surface)] ${
            isActive ? "bg-[var(--kb-active)] font-medium text-[var(--on-surface)]" : ""
          }`}
          style={{ paddingLeft: 12 + depth * 16 }}
          onClick={() => {
            navigateTo(node.id);
            if (!isExpanded && hasChildren) toggleExpand(node.id);
          }}
          onContextMenu={(e) => handleNodeContextMenu(e, node)}
        >
          <span
            className={`inline-flex h-4 w-4 shrink-0 items-center justify-center transition-transform duration-200 ease-in-out ${
              isExpanded ? "rotate-90" : "rotate-0"
            } ${!hasChildren ? "opacity-0" : "opacity-50"}`}
            onClick={(e) => {
              e.stopPropagation();
              if (hasChildren) toggleExpand(node.id);
            }}
          >
            <ChevronRight size={14} />
          </span>

          <span className="shrink-0 opacity-70">
            {isExpanded && hasChildren ? (
              <FolderOpen size={16} />
            ) : (
              <Folder size={16} />
            )}
          </span>

          <span className="flex-1 overflow-hidden text-ellipsis whitespace-nowrap leading-[1.4]">
            {node.name}
          </span>

          <button
            className="kb-tree-add-btn inline-flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded bg-transparent text-[var(--on-surface-variant)] opacity-0 transition-[opacity,background] duration-[120ms] hover:bg-[var(--kb-hover)]"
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
          <div className="overflow-hidden [animation:tree-expand_200ms_ease-out]">
            {node.children.map((child) => renderNode(child, depth + 1))}
          </div>
        )}
      </div>
    );
  };

  return (
    <nav
      className="kb-tree h-full w-[220px] min-w-[220px] overflow-x-hidden overflow-y-auto border-r border-[var(--kb-border)] py-3"
      aria-label="知识库目录"
      onContextMenu={handleBlankContextMenu}
    >
      <div className="mb-1">
        <div className="kb-tree-section flex items-center justify-between gap-1 px-4 py-1.5 text-[11px] font-semibold tracking-[0.5px] text-[var(--on-surface-variant)] uppercase select-none">
          <span>知识库</span>
          <button
            className="kb-tree-add-btn inline-flex h-[18px] w-[18px] cursor-pointer items-center justify-center rounded bg-transparent text-[var(--on-surface-variant)] opacity-0 transition-[opacity,background] duration-[120ms] hover:bg-[var(--kb-hover)]"
            onClick={() => handleCreateFolderClick(null)}
            aria-label="新建根文件夹"
          >
            <Plus size={14} />
          </button>
        </div>
        {folderTree.length === 0 ? (
          <div className="px-4 py-3 text-xs text-[var(--on-surface-variant)] opacity-50">
            暂无文件夹
          </div>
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
