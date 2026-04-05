import { create } from "zustand";

export interface HistoryEntry {
  folderId: string;
}

export interface KnowledgeNavigationState {
  currentFolderId: string | null;
  history: HistoryEntry[];
  historyIndex: number;
}

export const useKnowledgeNavigationStore = create<KnowledgeNavigationState>(() => ({
  currentFolderId: null,
  history: [],
  historyIndex: -1,
}));
