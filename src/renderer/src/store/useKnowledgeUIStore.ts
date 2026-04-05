import { create } from "zustand";

export type ViewMode = "grid" | "list";

export interface KnowledgeUIState {
  viewMode: ViewMode;
  searchQuery: string;
}

export const useKnowledgeUIStore = create<KnowledgeUIState>(() => ({
  viewMode: "grid",
  searchQuery: "",
}));
