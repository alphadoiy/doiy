import { create } from "zustand";
import type { Document, Folder, FolderWithChildren } from "@/shared/ipc";
export type { Document, Folder, FolderWithChildren } from "@/shared/ipc";

export interface KnowledgeDataState {
  folderTree: FolderWithChildren[];
  folderMap: Map<string, Folder>;
  documents: Document[];
  isLoading: boolean;
  error: string | null;
}

export const useKnowledgeDataStore = create<KnowledgeDataState>(() => ({
  folderTree: [],
  folderMap: new Map(),
  documents: [],
  isLoading: false,
  error: null,
}));
