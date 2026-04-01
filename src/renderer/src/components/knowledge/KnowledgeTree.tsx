import { ChevronRight, Folder, FolderOpen, Plus } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import {
  useKnowledgeStore,
  selectCurrentFolderId,
  selectFolderTree,
  type FolderWithChildren,
} from "../../store/useKnowledgeStore";

export default function KnowledgeTree() {
  const currentFolderId = useKnowledgeStore(selectCurrentFolderId);
  const folderTree = useKnowledgeStore(selectFolderTree);
  const navigateTo = useKnowledgeStore((s) => s.navigateTo);
  const createFolder = useKnowledgeStore((s) => s.createFolder);
  const loadFolders = useKnowledgeStore((s) => s.loadFolders);

  // Local UI state: which folder nodes are expanded in the tree
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set());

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
      const name = prompt("请输入文件夹名称：");
      if (name?.trim()) {
        await createFolder(name.trim(), parentId || null);
      }
    },
    [createFolder],
  );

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

  if (folderTree.length === 0) {
    return (
      <nav className="kb-tree" aria-label="知识库目录">
        <div className="kb-tree-section">
          <div className="kb-tree-section-label">
            <span>知识库</span>
          </div>
          <div className="kb-tree-empty">暂无文件夹</div>
        </div>
      </nav>
    );
  }

  return (
    <nav className="kb-tree" aria-label="知识库目录">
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
        {folderTree.map((node) => renderNode(node, 0))}
      </div>
    </nav>
  );
}
