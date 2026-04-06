import { Folder as FolderIcon, FileText, Files } from "lucide-react";
import HypotrochoidLoader from "../ui/HypotrochoidLoader";
import { useMemo, useState, useEffect } from "react";
import type { Folder, Document } from "../../store";

// ── Types ─────────────────────────────────────────────────────────────────────

export type CardItem =
  | { type: "folder"; data: Folder }
  | { type: "document"; data: Document };

interface KnowledgeCardProps {
  item: CardItem;
  onClick: (item: CardItem) => void;
  onContextMenu: (e: React.MouseEvent, item: CardItem) => void;
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function getTagStyle(fileType: "pdf" | "md" | "note" | "web"): { bg: string; text: string; label: string } {
  switch (fileType) {
    case "pdf":
      return { bg: "rgba(239, 68, 68, 0.15)", text: "#f87171", label: "PDF" };
    case "md":
      return { bg: "rgba(168, 85, 247, 0.15)", text: "#c084fc", label: "Markdown" };
    case "note":
      return { bg: "rgba(99, 102, 241, 0.15)", text: "#818cf8", label: "笔记" };
    case "web":
      return { bg: "rgba(16, 185, 129, 0.16)", text: "#34d399", label: "网页" };
    default:
      return { bg: "rgba(255,255,255,0.08)", text: "#a8a29e", label: "文件" };
  }
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatTimestamp(timestamp: number): string {
  const now = Date.now();
  const diff = now - timestamp;
  const seconds = Math.floor(diff / 1000);
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);
  const days = Math.floor(hours / 24);

  if (days > 7) {
    return new Date(timestamp).toLocaleDateString('zh-CN', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    });
  }
  if (days > 0) return `${days} 天前`;
  if (hours > 0) return `${hours} 小时前`;
  if (minutes > 0) return `${minutes} 分钟前`;
  return '刚刚';
}

// ── Component ─────────────────────────────────────────────────────────────────

export default function KnowledgeCard({
  item,
  onClick,
  onContextMenu,
}: KnowledgeCardProps) {
  const isFolder = item.type === "folder";
  const folder = isFolder ? item.data : null;
  const doc = !isFolder ? item.data : null;

  const [thumbnailUrl, setThumbnailUrl] = useState<string | null>(null);
  const [thumbnailError, setThumbnailError] = useState(false);

  // Handle click - both folders and documents use single click
  const handleClick = () => {
    onClick(item);
  };

  const tagStyle = useMemo(() => {
    if (!doc) return null;
    return getTagStyle(doc.fileType);
  }, [doc]);

  // Load thumbnail for document
  useEffect(() => {
    if (!doc || !doc.thumbnailPath || doc.thumbnailStatus !== "ready") {
      setThumbnailUrl(null);
      setThumbnailError(false);
      return;
    }

    // Get thumbnail from main process via file:// protocol
    // The main process should serve thumbnails from userData/thumbnails/
    const api = window.workbench;
    if (!api) {
      setThumbnailUrl(null);
      return;
    }

    // In Electron, we can use file:// protocol with absolute path
    // We'll need to get the absolute path from main process
    api
      .getThumbnailPath(doc.id)
      .then((res) => {
        if (res.ok && (res.data.dataUrl || res.data.path)) {
          if (res.data.dataUrl) {
            setThumbnailUrl(res.data.dataUrl);
            setThumbnailError(false);
            return;
          }
          const normalizedPath = res.data.path.replaceAll("\\", "/");
          setThumbnailUrl(encodeURI(`file://${normalizedPath}`));
          setThumbnailError(false);
        } else {
          setThumbnailUrl(null);
        }
      })
      .catch(() => {
        setThumbnailUrl(null);
      });
  }, [doc]);

  // Generate pseudo-random thumbnail lines for document cards (fallback)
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
  const meta = doc
    ? doc.fileType === "web"
      ? formatTimestamp(doc.createdAt)
      : formatFileSize(doc.fileSize)
    : null;

  // Determine thumbnail content
  const showRealThumbnail = thumbnailUrl && !thumbnailError;
  const showGenerating = doc?.thumbnailStatus === "generating";
  const showFailed = doc?.thumbnailStatus === "failed";
  // Thumbnail display strategy: object-cover + object-top to fill container, align to top
  const thumbnailImageClassName = "absolute inset-0 h-full w-full object-cover object-top";

  return (
    <div
      data-kb-card="true"
      className="kb-card group flex w-full cursor-pointer select-none flex-col overflow-hidden rounded-[10px] border border-[var(--kb-card-border)] bg-[var(--kb-card)] transition-[transform,box-shadow,border-color] duration-200 ease-out hover:-translate-y-0.5 hover:border-[var(--kb-card-border-hover)] hover:shadow-[0_8px_24px_rgba(0,0,0,0.2)] active:scale-[0.98]"
      onClick={handleClick}
      onContextMenu={(e) => onContextMenu(e, item)}
    >
      {isFolder ? (
        // 文件夹卡片：上下两部分结构
        <>
          {/* 上半部分：图标 + 名称 - 锁定 4:3 比例 */}
          <div className="flex aspect-[4/3] w-full flex-col items-center justify-center gap-3.5 px-4 pb-4 pt-6">
            <div
              className="flex h-[72px] w-[72px] flex-shrink-0 items-center justify-center rounded-[14px] transition-transform duration-[180ms] ease-out group-hover:scale-105 [&>svg]:opacity-45"
              style={{ background: thumbnailBg }}
            >
              <FolderIcon size={48} strokeWidth={1.2} />
            </div>
            <div className="line-clamp-2 max-w-full break-words text-center text-[13.5px] leading-[1.4] font-medium text-[var(--on-surface)]">
              {displayName}
            </div>
          </div>

          {/* 下半部分：内容数量 + 更新时间 - 固定高度 58px */}
          <div className="flex h-[58px] shrink-0 flex-col gap-[7px] border-t border-[var(--kb-border)] bg-[rgba(0,0,0,0.12)] px-3.5 py-3 backdrop-brightness-95">
            <div className="flex items-center gap-1.5 text-xs font-medium text-[var(--on-surface)] [&>svg]:shrink-0 [&>svg]:opacity-65">
              <Files size={12} />
              <span>{folder!.itemCount ?? 0} 项</span>
            </div>
            <div className="pl-[18px] text-[11px] whitespace-nowrap text-[var(--on-surface-variant)] opacity-70">
              {formatTimestamp(folder!.updatedAt)}
            </div>
          </div>
        </>
      ) : (
        // 文档卡片：保持原有布局
        <>
          {/* 缩略图区域 - 锁定 4:3 比例 */}
          <div
            className="relative flex aspect-[4/3] w-full items-center justify-center overflow-hidden"
            style={{ background: thumbnailBg }}
          >
            {showRealThumbnail ? (
              <img
                src={thumbnailUrl}
                alt={displayName}
                className={thumbnailImageClassName}
                onError={() => setThumbnailError(true)}
              />
            ) : showGenerating ? (
              <div className="absolute inset-0 flex flex-col items-center justify-center text-[var(--on-surface-variant)] opacity-60">
                <HypotrochoidLoader size={24} className="gap-1" />
                <span className="mt-1 text-[10px]">
                  生成中...
                </span>
              </div>
            ) : (
              <div className="absolute inset-3 flex flex-col gap-[5px] opacity-35">
                {thumbnailLines.map((line, i) => (
                  <div
                    key={i}
                    className="h-[3px] rounded-[2px] bg-current"
                    style={{ width: line.width }}
                  />
                ))}
              </div>
            )}
          </div>

          {/* 底部信息区域 - 固定高度 58px */}
          <div className="flex h-[58px] shrink-0 flex-col gap-1.5 border-t border-[var(--kb-border)] bg-[rgba(0,0,0,0.12)] px-3 py-2 backdrop-brightness-95">
            <div
              className="truncate text-[12.5px] leading-[1.45] font-medium text-[var(--on-surface)]"
              title={displayName}
            >
              {displayName}
            </div>
            <div className="flex items-center justify-between gap-2">
              {tagStyle && (
                <span
                  className="inline-flex items-center gap-[3px] rounded text-[11px] font-medium whitespace-nowrap"
                  style={{ padding: "2px 6px", background: tagStyle.bg, color: tagStyle.text }}
                >
                  <FileText size={10} /> {tagStyle.label}
                </span>
              )}
              <span className="text-[11px] whitespace-nowrap text-[var(--on-surface-variant)] opacity-70">
                {meta}
              </span>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
