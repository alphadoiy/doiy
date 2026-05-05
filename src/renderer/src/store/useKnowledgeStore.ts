import { create } from "zustand";
import type {
  Document,
  DocumentIndexStatus,
  DocumentPipelineThumbnailStatus,
  DocumentWikiStatus,
  Folder,
  FolderWithChildren,
  WikiFileEntry,
} from "@/shared/ipc";

export type {
  Document,
  DocumentIndexStatus,
  DocumentPipelineThumbnailStatus,
  DocumentWikiStatus,
  Folder,
  FolderWithChildren,
  WikiFileEntry,
} from "@/shared/ipc";

export type ViewMode = "grid" | "list";

export interface KnowledgeHistoryEntry {
  folderId: string;
}

export interface DocumentPipelineSnapshot {
  index: DocumentIndexStatus | null;
  wiki: DocumentWikiStatus | null;
  thumbnail: DocumentPipelineThumbnailStatus | null;
}

export interface KnowledgeState {
  // navigation
  currentFolderId: string | null;
  history: KnowledgeHistoryEntry[];
  historyIndex: number;
  // data
  folderTree: FolderWithChildren[];
  folderMap: Map<string, Folder>;
  documents: Document[];
  wikiFiles: WikiFileEntry[];
  pipelineStatusMap: Record<string, DocumentPipelineSnapshot>;
  pendingUploadByDocumentId: Record<string, true>;
  wikiCleanupRetryContext: { sourceId: string; sourceName: string; reason?: string } | null;
  // ui
  viewMode: ViewMode;
  searchQuery: string;
  // async
  isLoading: boolean;
  error: string | null;
}

export const useKnowledgeStore = create<KnowledgeState>(() => ({
  currentFolderId: null,
  history: [],
  historyIndex: -1,
  folderTree: [],
  folderMap: new Map(),
  documents: [],
  wikiFiles: [],
  pipelineStatusMap: {},
  pendingUploadByDocumentId: {},
  wikiCleanupRetryContext: null,
  viewMode: "grid",
  searchQuery: "",
  isLoading: false,
  error: null,
}));

/** Find children folders of a given parent in the folder tree */
export function findChildrenFolders(
  tree: FolderWithChildren[],
  parentId: string | null,
): FolderWithChildren[] {
  if (parentId === null) return tree;
  for (const node of tree) {
    if (node.id === parentId) return node.children;
    const found = findChildrenFolders(node.children, parentId);
    if (found.length > 0) return found;
  }
  return [];
}

/** Build breadcrumb path from a folder to root */
export function buildBreadcrumb(
  folderId: string | null,
  folderMap: Map<string, Folder>,
): { id: string; label: string }[] {
  const result: { id: string; label: string }[] = [{ id: "__root__", label: "知识库" }];
  if (!folderId) return result;

  const path: { id: string; label: string }[] = [];
  let id: string | null = folderId;

  while (id) {
    const folder = folderMap.get(id);
    if (!folder) break;
    path.unshift({ id: folder.id, label: folder.name });
    id = folder.parentId;
  }

  return [...result, ...path];
}
