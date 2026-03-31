import { ChevronRight, Folder, FolderOpen, Globe, Plus } from "lucide-react";
import { useCallback, useState } from "react";
import type { KnowledgeNode, TreeSection } from "./knowledgeData";

interface KnowledgeTreeProps {
  sections: TreeSection[];
  activeNodeId: string | null;
  onNavigate: (nodeId: string) => void;
  onCreateFolder: (parentId: string) => void;
}

export default function KnowledgeTree({
  sections,
  activeNodeId,
  onNavigate,
  onCreateFolder,
}: KnowledgeTreeProps) {
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => {
    // Default: expand all section roots and the first folder
    const ids = new Set<string>();
    for (const section of sections) {
      for (const child of section.children) {
        ids.add(child.id);
      }
    }
    return ids;
  });

  const toggleExpand = useCallback((id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const renderNode = (node: KnowledgeNode, depth: number) => {
    const isFolder = node.type === "folder";
    const isExpanded = expandedIds.has(node.id);
    const isActive = activeNodeId === node.id;
    const hasChildren = isFolder && node.children && node.children.length > 0;

    return (
      <div key={node.id}>
        <div
          className={`kb-tree-node ${isActive ? "active" : ""}`}
          style={{ paddingLeft: 12 + depth * 16 }}
          onClick={() => {
            if (isFolder) {
              onNavigate(node.id);
              if (!isExpanded) toggleExpand(node.id);
            }
          }}
        >
          {isFolder ? (
            <span
              className={`kb-tree-chevron ${isExpanded ? "expanded" : ""}`}
              onClick={(e) => {
                e.stopPropagation();
                toggleExpand(node.id);
              }}
            >
              <ChevronRight size={14} />
            </span>
          ) : (
            <span className="kb-tree-chevron" style={{ opacity: 0 }}>
              <ChevronRight size={14} />
            </span>
          )}

          <span className="kb-tree-icon">
            {isFolder ? (
              isExpanded ? (
                <FolderOpen size={16} />
              ) : (
                <Folder size={16} />
              )
            ) : (
              <Globe size={14} />
            )}
          </span>

          <span className="kb-tree-label">{node.name}</span>

          {/* Check canCreate on shared structure nodes */}
          {node.canCreate && (
            <button
              className="kb-tree-add-btn"
              onClick={(e) => {
                e.stopPropagation();
                onCreateFolder(node.id);
              }}
              aria-label="创建知识库"
            >
              <Plus size={14} />
            </button>
          )}
        </div>

        {isFolder && isExpanded && hasChildren && (
          <div className="kb-tree-children">
            {node.children!.map((child) => renderNode(child, depth + 1))}
          </div>
        )}
      </div>
    );
  };

  return (
    <nav className="kb-tree" aria-label="知识库目录">
      {sections.map((section) => (
        <div key={section.id} className="kb-tree-section">
          <div className="kb-tree-section-label">
            <span>{section.label}</span>
          </div>
          {section.children.map((node) => renderNode(node, 0))}
        </div>
      ))}
    </nav>
  );
}
