import {
  AlertTriangle,
  BookOpenCheck,
  BookX,
  CheckCircle2,
  CircleOff,
  Clock3,
  Loader2,
  RefreshCw,
  type LucideIcon,
} from "lucide-react";
import type { DocumentPipelineSnapshot } from "./useKnowledgeStore";

export type PipelineBadge = {
  icon: LucideIcon;
  color: string;
  title: string;
  spin?: boolean;
};

export function getEmbeddingBadge(
  snapshot: DocumentPipelineSnapshot | undefined,
  uploadPending: boolean,
): PipelineBadge | null {
  if (uploadPending && !snapshot?.index) {
    return { icon: RefreshCw, color: "text-[var(--on-surface)]", title: "已上传，正在等待索引进度…", spin: true };
  }
  const index = snapshot?.index;
  if (!index) return null;
  switch (index.status) {
    case "pending":
      return { icon: RefreshCw, color: "text-amber-300", title: "待索引（embedding）", spin: true };
    case "indexing":
      return { icon: RefreshCw, color: "text-[var(--on-surface)]", title: "索引与嵌入进行中…", spin: true };
    case "ready":
      return { icon: CheckCircle2, color: "text-emerald-300", title: "已索引" };
    case "failed":
      return {
        icon: AlertTriangle,
        color: "text-rose-300",
        title: index.errorMessage?.trim() ? `索引失败：${index.errorMessage.trim()}。右键可重新索引。` : "索引失败",
      };
    case "stale":
      return { icon: Clock3, color: "text-amber-300", title: "索引待更新" };
    case "skipped":
      return { icon: CircleOff, color: "text-[var(--on-surface-variant)]", title: "未索引" };
    default:
      return null;
  }
}

export function getWikiBadge(snapshot: DocumentPipelineSnapshot | undefined): PipelineBadge | null {
  const wiki = snapshot?.wiki;
  if (!wiki) return null;
  switch (wiki.status) {
    case "compiling":
      return { icon: Loader2, color: "text-[var(--on-surface)]", title: "Wiki 生成中…", spin: true };
    case "succeeded":
      return { icon: BookOpenCheck, color: "text-emerald-300", title: "Wiki 已生成" };
    case "failed": {
      const parts: string[] = ["Wiki 生成失败"];
      if (wiki.errorMessage?.trim()) parts.push(`：${wiki.errorMessage.trim()}`);
      if (wiki.errorCode) parts.push(`（${wiki.errorCode}）`);
      return { icon: BookX, color: "text-rose-300", title: `${parts.join("")}。右键可重新生成。` };
    }
    default:
      return null;
  }
}

export function isPipelineBusy(snapshot: DocumentPipelineSnapshot | undefined, uploadPending: boolean): boolean {
  if (uploadPending) return true;
  const indexBusy = snapshot?.index?.status === "pending" || snapshot?.index?.status === "indexing";
  const wikiBusy = snapshot?.wiki?.status === "compiling";
  return Boolean(indexBusy || wikiBusy);
}
