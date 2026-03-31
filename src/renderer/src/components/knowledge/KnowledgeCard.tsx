import { Folder } from "lucide-react";
import { useMemo } from "react";
import type { KnowledgeNode } from "./knowledgeData";
import { getTagColor, getTagIcon } from "./knowledgeData";

interface KnowledgeCardProps {
  node: KnowledgeNode;
  onDoubleClick: (node: KnowledgeNode) => void;
  onContextMenu: (e: React.MouseEvent, node: KnowledgeNode) => void;
}

export default function KnowledgeCard({
  node,
  onDoubleClick,
  onContextMenu,
}: KnowledgeCardProps) {
  const isFolder = node.type === "folder";

  const tagStyle = useMemo(() => {
    if (!node.tag) return null;
    const colors = getTagColor(node.tag);
    return { background: colors.bg, color: colors.text };
  }, [node.tag]);

  // Generate pseudo-random thumbnail lines for document cards
  const thumbnailLines = useMemo(() => {
    if (isFolder) return [];
    const hue = node.hue ?? 200;
    const lines: { width: string }[] = [];
    // Generate 6-8 lines of varying width to simulate text preview
    const seed = hue;
    const count = 6 + (seed % 3);
    for (let i = 0; i < count; i++) {
      const w = 40 + ((seed * (i + 1) * 7) % 55);
      lines.push({ width: `${w}%` });
    }
    return lines;
  }, [isFolder, node.hue]);

  const thumbnailBg = useMemo(() => {
    if (isFolder) {
      return "linear-gradient(135deg, rgba(255,255,255,0.03) 0%, rgba(255,255,255,0.06) 100%)";
    }
    const hue = node.hue ?? 200;
    return `linear-gradient(135deg, hsl(${hue}, 15%, 18%) 0%, hsl(${(hue + 30) % 360}, 12%, 14%) 100%)`;
  }, [isFolder, node.hue]);

  return (
    <div
      className={`kb-card ${isFolder ? "folder" : ""}`}
      onDoubleClick={() => onDoubleClick(node)}
      onContextMenu={(e) => onContextMenu(e, node)}
    >
      <div
        className="kb-card-thumbnail"
        style={{ background: thumbnailBg }}
      >
        {isFolder ? (
          <Folder size={40} strokeWidth={1.2} />
        ) : (
          <div className="kb-card-thumbnail-lines">
            {thumbnailLines.map((line, i) => (
              <div
                key={i}
                className="kb-card-thumbnail-line"
                style={{ width: line.width }}
              />
            ))}
          </div>
        )}
      </div>

      <div className="kb-card-body">
        <div className="kb-card-title">{node.name}</div>
        <div className="kb-card-meta">
          {node.tag && tagStyle ? (
            <span className="kb-card-tag" style={tagStyle}>
              {getTagIcon(node.tag)} {node.tag}
            </span>
          ) : (
            <span />
          )}
          {node.pageInfo && (
            <span className="kb-card-pages">{node.pageInfo}</span>
          )}
          {isFolder && node.children && (
            <span className="kb-card-pages">
              {node.children.length} 项
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
