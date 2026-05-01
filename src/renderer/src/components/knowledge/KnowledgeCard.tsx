import {
  Folder as FolderIcon,
  FileText,
  Files,
  RefreshCw,
  CheckCircle2,
  Clock3,
  AlertTriangle,
  CircleOff,
  BookX,
  Loader2,
  BookOpenCheck,
  type LucideIcon,
} from "lucide-react";
import HypotrochoidLoader from "../ui/HypotrochoidLoader";
import { useMemo, useState, useEffect } from "react";
import { useMachine } from "@xstate/react";
import type { SnapshotFrom } from "xstate";
import type { Document, DocumentIndexStatus, DocumentWikiStatus, Folder, WikiFileEntry } from "../../store";
import { useKnowledgeActionsStore, useKnowledgeDataStore } from "../../store";
import {
  documentCardPipelineMachine,
  selectDocumentPipelineIsBusy,
} from "../../store/documentCardPipelineMachine";

export type CardItem =
  | { type: "folder"; data: Folder }
  | { type: "document"; data: Document }
  | { type: "wiki-file"; data: WikiFileEntry };

interface KnowledgeCardProps {
  item: CardItem;
  onClick: (item: CardItem) => void;
  onContextMenu: (e: React.MouseEvent, item: CardItem) => void;
}

function getTagStyle(fileType: "pdf" | "md" | "note" | "web" | "wiki"): { bg: string; text: string; label: string } {
  switch (fileType) {
    case "pdf":
      return { bg: "rgba(239, 68, 68, 0.15)", text: "#f87171", label: "PDF" };
    case "md":
      return { bg: "rgba(168, 85, 247, 0.15)", text: "#c084fc", label: "Markdown" };
    case "note":
      return { bg: "rgba(99, 102, 241, 0.15)", text: "#818cf8", label: "笔记" };
    case "web":
      return { bg: "rgba(16, 185, 129, 0.16)", text: "#34d399", label: "网页" };
    case "wiki":
      return { bg: "rgba(59,130,246,0.16)", text: "#93c5fd", label: "Wiki" };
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

type DocumentCardPipelineSnapshot = SnapshotFrom<typeof documentCardPipelineMachine>;

function wikiFailureTooltip(wiki: DocumentWikiStatus): string {
  const parts: string[] = ["Wiki 生成失败"];
  if (wiki.errorMessage?.trim()) {
    parts.push(`：${wiki.errorMessage.trim()}`);
  }
  if (wiki.errorCode) {
    parts.push(`（${wiki.errorCode}）`);
  }
  return `${parts.join("")}。右键可重新生成。`;
}

type EmbeddingBadge = {
  icon: LucideIcon;
  color: string;
  title: string;
  spin?: boolean;
};

function getEmbeddingBadgeFromSnapshot(
  snapshot: DocumentCardPipelineSnapshot,
  index: DocumentIndexStatus | null | undefined,
): EmbeddingBadge | null {
  if (snapshot.matches({ embedding: "unknown" })) return null;
  if (snapshot.matches({ embedding: "uploadPending" })) {
    return {
      icon: RefreshCw,
      color: "text-sky-300",
      title: "已上传，正在等待索引进度…",
      spin: true,
    };
  }
  if (snapshot.matches({ embedding: "pending" })) {
    return {
      icon: RefreshCw,
      color: "text-amber-300",
      title: "待索引（embedding）",
      spin: true,
    };
  }
  if (snapshot.matches({ embedding: "indexing" })) {
    return {
      icon: RefreshCw,
      color: "text-sky-300",
      title: "索引与嵌入进行中…",
      spin: true,
    };
  }
  if (snapshot.matches({ embedding: "ready" })) {
    return { icon: CheckCircle2, color: "text-emerald-300", title: "已索引" };
  }
  if (snapshot.matches({ embedding: "failed" })) {
    const msg = index?.errorMessage?.trim();
    return {
      icon: AlertTriangle,
      color: "text-rose-300",
      title: msg ? `索引失败：${msg}。右键可重新索引。` : "索引失败",
    };
  }
  if (snapshot.matches({ embedding: "stale" })) {
    return { icon: Clock3, color: "text-amber-300", title: "索引待更新" };
  }
  if (snapshot.matches({ embedding: "skipped" })) {
    return { icon: CircleOff, color: "text-[var(--on-surface-variant)]", title: "未索引" };
  }
  return null;
}

type WikiBadge = {
  icon: LucideIcon;
  color: string;
  title: string;
  spin?: boolean;
};

function getWikiBadgeFromSnapshot(
  snapshot: DocumentCardPipelineSnapshot,
  wiki: DocumentWikiStatus | null | undefined,
): WikiBadge | null {
  if (snapshot.matches({ wiki: "absent" })) return null;
  if (snapshot.matches({ wiki: "compiling" })) {
    return {
      icon: Loader2,
      color: "text-sky-300",
      title: "Wiki 生成中…",
      spin: true,
    };
  }
  if (snapshot.matches({ wiki: "succeeded" })) {
    return {
      icon: BookOpenCheck,
      color: "text-emerald-300",
      title: "Wiki 已生成",
    };
  }
  if (snapshot.matches({ wiki: "failed" }) && wiki) {
    return {
      icon: BookX,
      color: "text-rose-300",
      title: wikiFailureTooltip(wiki),
    };
  }
  return null;
}

export default function KnowledgeCard({
  item,
  onClick,
  onContextMenu,
}: KnowledgeCardProps) {
  const isFolder = item.type === "folder";
  const isWikiFile = item.type === "wiki-file";
  const folder = isFolder ? item.data : null;
  const doc = item.type === "document" ? item.data : null;
  const wikiFile = isWikiFile ? item.data : null;

  const [thumbnailUrl, setThumbnailUrl] = useState<string | null>(null);
  const [thumbnailError, setThumbnailError] = useState(false);
  const getThumbnailDataUrl = useKnowledgeActionsStore((s) => s.getThumbnailDataUrl);
  const regenerateThumbnail = useKnowledgeActionsStore((s) => s.regenerateThumbnail);
  const indexStatusMap = useKnowledgeDataStore((s) => s.documentIndexStatusMap);
  const wikiStatusMap = useKnowledgeDataStore((s) => s.documentWikiStatusMap);
  const uploadProcessingByDocumentId = useKnowledgeDataStore((s) => s.uploadProcessingByDocumentId);
  const [isRetryingThumbnail, setIsRetryingThumbnail] = useState(false);

  const [pipelineState, sendPipeline] = useMachine(documentCardPipelineMachine);

  const handleClick = () => {
    onClick(item);
  };

  const tagStyle = useMemo(() => {
    if (wikiFile) return getTagStyle("wiki");
    if (!doc) return null;
    return getTagStyle(doc.fileType);
  }, [doc, wikiFile]);

  useEffect(() => {
    if (!doc || !doc.thumbnailPath || doc.thumbnailStatus !== "ready") {
      setThumbnailUrl(null);
      setThumbnailError(false);
      return;
    }

    getThumbnailDataUrl(doc.id)
      .then((url) => {
        if (url) {
          setThumbnailUrl(url);
          setThumbnailError(false);
        } else {
          setThumbnailUrl(null);
        }
      })
      .catch(() => {
        setThumbnailUrl(null);
      });
  }, [doc, getThumbnailDataUrl]);

  useEffect(() => {
    if (!doc) return;
    if (doc.thumbnailStatus !== "failed") {
      setIsRetryingThumbnail(false);
    }
  }, [doc]);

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
    if (wikiFile) {
      return "linear-gradient(135deg, rgba(59,130,246,0.2) 0%, rgba(37,99,235,0.1) 100%)";
    }
    const hue = doc ? (doc.createdAt % 360) : 200;
    return `linear-gradient(135deg, hsl(${hue}, 15%, 18%) 0%, hsl(${(hue + 30) % 360}, 12%, 14%) 100%)`;
  }, [isFolder, doc, wikiFile]);

  const displayName = isFolder ? folder!.name : (doc ? doc.originalName : (wikiFile?.title ?? ""));
  const indexStatus = doc ? indexStatusMap[doc.id] : null;
  const wikiStatus = doc ? wikiStatusMap[doc.id] : null;
  const uploadProcessing = Boolean(doc && uploadProcessingByDocumentId[doc.id]);

  useEffect(() => {
    if (!doc) return;
    sendPipeline({
      type: "SYNC",
      index: indexStatus ?? null,
      wiki: wikiStatus ?? null,
      uploadProcessing,
    });
  }, [doc, indexStatus, wikiStatus, uploadProcessing, sendPipeline]);

  const embeddingBadge = doc ? getEmbeddingBadgeFromSnapshot(pipelineState, indexStatus) : null;
  const wikiBadge = doc ? getWikiBadgeFromSnapshot(pipelineState, wikiStatus) : null;
  const pipelineBusy = doc ? selectDocumentPipelineIsBusy(pipelineState) : false;

  const meta = doc
    ? doc.fileType === "web"
      ? formatTimestamp(doc.createdAt)
      : formatFileSize(doc.fileSize)
    : wikiFile
      ? formatTimestamp(wikiFile.updatedAt)
      : null;

  const showRealThumbnail = thumbnailUrl && !thumbnailError;
  const showGenerating = doc?.thumbnailStatus === "pending" || doc?.thumbnailStatus === "generating" || isRetryingThumbnail;
  const showFailed = doc?.thumbnailStatus === "failed";
  const thumbnailImageClassName = "absolute inset-0 h-full w-full object-cover object-top";

  return (
    <div
      data-kb-card="true"
      className={`kb-card group flex w-full cursor-pointer select-none flex-col overflow-hidden rounded-[10px] border border-[var(--kb-card-border)] bg-[var(--kb-card)] transition-[transform,box-shadow,border-color,box-shadow] duration-200 ease-out hover:-translate-y-0.5 hover:border-[var(--kb-card-border-hover)] hover:shadow-[0_8px_24px_rgba(0,0,0,0.2)] active:scale-[0.98]${pipelineBusy ? " ring-1 ring-sky-400/45 shadow-[0_0_0_1px_rgba(56,189,248,0.12)]" : ""}`}
      onClick={handleClick}
      onContextMenu={(e) => onContextMenu(e, item)}
    >
      {isFolder ? (
        <>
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
        <>
          <div
            className="relative flex aspect-[4/3] w-full items-center justify-center overflow-hidden"
            style={{ background: thumbnailBg }}
          >
            {wikiFile ? (
              <div className="absolute inset-0 flex items-center justify-center text-[var(--on-surface)]/70">
                <FileText size={54} strokeWidth={1.35} />
              </div>
            ) : (
              <>
                {embeddingBadge && (
                  <span
                    className={`absolute left-2 top-2 z-10 inline-flex items-center justify-center rounded-md bg-black/35 p-1 backdrop-blur-[2px] ${embeddingBadge.color}`}
                    title={embeddingBadge.title}
                    aria-label={embeddingBadge.title}
                  >
                    <embeddingBadge.icon
                      size={12}
                      strokeWidth={2}
                      className={embeddingBadge.spin ? "animate-spin" : ""}
                    />
                  </span>
                )}
                {wikiBadge && (
                  <span
                    className={`absolute right-2 top-2 z-10 inline-flex items-center justify-center rounded-md bg-black/35 p-1 backdrop-blur-[2px] ${wikiBadge.color}`}
                    title={wikiBadge.title}
                    aria-label={wikiBadge.title}
                  >
                    <wikiBadge.icon
                      size={12}
                      strokeWidth={2}
                      className={wikiBadge.spin ? "animate-spin" : ""}
                    />
                  </span>
                )}
                {showRealThumbnail ? (
                  <img
                    src={thumbnailUrl}
                    alt={displayName}
                    className={thumbnailImageClassName}
                    onError={() => setThumbnailError(true)}
                  />
                ) : showGenerating ? (
                  <div
                    className="absolute inset-0 flex flex-col items-center justify-center text-[var(--on-surface-variant)]"
                    style={{
                      background:
                        "radial-gradient(circle at 30% 22%, rgba(255,255,255,0.16) 0%, rgba(255,255,255,0.02) 36%), linear-gradient(155deg, rgba(20,24,34,0.92) 0%, rgba(14,18,28,0.95) 100%)",
                    }}
                  >
                    <HypotrochoidLoader size={24} className="gap-1 text-[var(--on-surface)] opacity-80" />
                    <span className="mt-1 text-[10px] opacity-75">
                      生成中...
                    </span>
                  </div>
                ) : showFailed ? (
                  <div className="absolute inset-0 flex items-center justify-center px-4">
                    <button
                      type="button"
                      className="inline-flex items-center gap-1.5 rounded-md border border-[var(--kb-border)] bg-[rgba(0,0,0,0.32)] px-2.5 py-1.5 text-[11px] font-medium text-[var(--on-surface)] transition-colors hover:bg-[rgba(0,0,0,0.42)]"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (!doc || isRetryingThumbnail) return;
                        setIsRetryingThumbnail(true);
                        void regenerateThumbnail(doc.id);
                      }}
                      onContextMenu={(e) => e.stopPropagation()}
                      aria-label="刷新缩略图"
                      disabled={isRetryingThumbnail}
                    >
                      <RefreshCw size={12} className={isRetryingThumbnail ? "animate-spin" : ""} />
                      刷新缩略图
                    </button>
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
              </>
            )}
          </div>

          <div className="flex h-[58px] shrink-0 flex-col gap-1.5 border-t border-[var(--kb-border)] bg-[rgba(0,0,0,0.12)] px-3 py-2 backdrop-brightness-95">
            <div
              className="truncate text-[12.5px] leading-[1.45] font-medium text-[var(--on-surface)]"
              title={displayName}
            >
              {displayName}
            </div>
            <div className="flex items-center justify-between gap-2">
              {tagStyle && (
                <div className="flex items-center gap-2">
                  <span
                    className="inline-flex items-center gap-[3px] rounded text-[11px] font-medium whitespace-nowrap"
                    style={{ padding: "2px 6px", background: tagStyle.bg, color: tagStyle.text }}
                  >
                    <FileText size={10} /> {tagStyle.label}
                  </span>
                </div>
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
