import { Folder as FolderIcon, FileText } from "lucide-react";
import { useMemo } from "react";
import type { Folder, Document } from "../../store";

// ── Types ─────────────────────────────────────────────────────────────────────

export type CardItem =
  | { type: "folder"; data: Folder }
  | { type: "document"; data: Document };

interface KnowledgeCardProps {
  item: CardItem;
  onDoubleClick: (item: CardItem) => void;
  onContextMenu: (e: React.MouseEvent, item: CardItem) => void;
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function getTagStyle(fileType: "pdf" | "md"): { bg: string; text: string; label: string } {
  switch (fileType) {
    case "pdf":
      return { bg: "rgba(239, 68, 68, 0.15)", text: "#f87171", label: "PDF" };
    case "md":
      return { bg: "rgba(168, 85, 247, 0.15)", text: "#c084fc", label: "Markdown" };
    default:
      return { bg: "rgba(255,255,255,0.08)", text: "#a8a29e", label: "文件" };
  }
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

// ── Component ─────────────────────────────────────────────────────────────────

export default function KnowledgeCard({
  item,
  onDoubleClick,
  onContextMenu,
}: KnowledgeCardProps) {
  const isFolder = item.type === "folder";
  const folder = isFolder ? item.data : null;
  const doc = !isFolder ? item.data : null;

  const tagStyle = useMemo(() => {
    if (!doc) return null;
    return getTagStyle(doc.fileType);
  }, [doc]);

  // Generate pseudo-random thumbnail lines for document cards
  const thumbnailLines = useMemo(() => {
    if (isFolder || !doc) return [];
    const seed = doc.createdAt % 360;
    const lines: { width: string }[] = [];
    const count = 6 + (seed % 3);
    for (let i = 0; i < count; i++) {
      const w = 40 + ((seed * (i + 1) * 7) % 55);
      lines.push({ width: `${w}%` });
    }
    return lines;
  }, [isFolder, doc]);

  const thumbnailBg = useMemo(() => {
    if (isFolder) {
      return "linear-gradient(135deg, rgba(255,255,255,0.03) 0%, rgba(255,255,255,0.06) 100%)";
    }
    const hue = doc ? (doc.createdAt % 360) : 200;
    return `linear-gradient(135deg, hsl(${hue}, 15%, 18%) 0%, hsl(${(hue + 30) % 360}, 12%, 14%) 100%)`;
  }, [isFolder, doc]);

  const displayName = isFolder ? folder!.name : doc!.originalName;
  const meta = doc ? formatFileSize(doc.fileSize) : null;

  return (
    <div
      className={`kb-card ${isFolder ? "folder" : ""}`}
      onDoubleClick={() => onDoubleClick(item)}
      onContextMenu={(e) => onContextMenu(e, item)}
    >
      <div className="kb-card-thumbnail" style={{ background: thumbnailBg }}>
        {isFolder ? (
          <FolderIcon size={40} strokeWidth={1.2} />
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
        <div className="kb-card-title">{displayName}</div>
        <div className="kb-card-meta">
          {tagStyle ? (
            <span
              className="kb-card-tag"
              style={{ background: tagStyle.bg, color: tagStyle.text }}
            >
              <FileText size={10} /> {tagStyle.label}
            </span>
          ) : (
            <span />
          )}
          {meta && <span className="kb-card-pages">{meta}</span>}
        </div>
      </div>
    </div>
  );
}
