import { create } from "zustand";
import type {
  Document,
  DocumentIndexStatus,
  DocumentWikiStatus,
  Folder,
  FolderWithChildren,
  WikiFileEntry,
} from "@/shared/ipc";
export type {
  Document,
  DocumentIndexStatus,
  DocumentWikiStatus,
  Folder,
  FolderWithChildren,
  WikiFileEntry,
} from "@/shared/ipc";

export interface KnowledgeDataState {
  folderTree: FolderWithChildren[];
  folderMap: Map<string, Folder>;
  documents: Document[];
  wikiFiles: WikiFileEntry[];
  documentIndexStatusMap: Record<string, DocumentIndexStatus | null>;
  documentWikiStatusMap: Record<string, DocumentWikiStatus | null>;
  /** Document ids from a recent upload until first index status push or list merge supplies index row */
  uploadProcessingByDocumentId: Record<string, true>;
  isLoading: boolean;
  error: string | null;
}

export const useKnowledgeDataStore = create<KnowledgeDataState>(() => ({
  folderTree: [],
  folderMap: new Map(),
  documents: [],
  wikiFiles: [],
  documentIndexStatusMap: {},
  documentWikiStatusMap: {},
  uploadProcessingByDocumentId: {},
  isLoading: false,
  error: null,
}));

// ── Utility Functions ─────────────────────────────────────────────────────────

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
