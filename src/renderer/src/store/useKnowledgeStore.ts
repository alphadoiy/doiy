import { create } from "zustand";
import type {
  Document,
  Folder,
  FolderWithChildren,
  ThumbnailStatusChangedPayload,
} from "@/shared/ipc";
export type { Document, Folder, FolderWithChildren } from "@/shared/ipc";

// ── Types (matching electron.d.ts) ────────────────────────────────────────────
export type ViewMode = "grid" | "list";
interface HistoryEntry {
  folderId: string;
}

interface KnowledgeState {
  // Data
  folderTree: FolderWithChildren[];
  folderMap: Map<string, Folder>;
  documents: Document[];

  // Navigation
  currentFolderId: string | null;
  history: HistoryEntry[];
  historyIndex: number;

  // UI
  viewMode: ViewMode;
  searchQuery: string;
  isLoading: boolean;
  error: string | null;
}

interface KnowledgeActions {
  // Data loading
  loadFolders: () => Promise<void>;
  loadDocuments: (folderId: string) => Promise<void>;

  // Navigation
  navigateTo: (folderId: string, pushHistory?: boolean) => void;
  goBack: () => void;
  goForward: () => void;

  // UI
  setViewMode: (mode: ViewMode) => void;
  setSearchQuery: (query: string) => void;
  setError: (error: string | null) => void;
  subscribeThumbnailUpdates: () => () => void;

  // Folder operations
  createFolder: (name: string, parentId?: string | null) => Promise<void>;
  renameFolder: (folderId: string, newName: string) => Promise<void>;
  deleteFolder: (folderId: string) => Promise<void>;

  // Document operations
  uploadDocuments: () => Promise<void>;
  uploadFromPaths: (filePaths: string[]) => Promise<void>;
  deleteDocument: (documentId: string) => Promise<void>;
  renameDocument: (documentId: string, newName: string) => Promise<void>;
  createDocumentFromText: (folderId: string, originalName: string, content: string) => Promise<Document | null>;
  createDocumentFromNote: (noteId: string, folderId: string) => Promise<Document | null>;

  // Chat
  submitQuery: (text: string) => void;
}

// ── Selectors ─────────────────────────────────────────────────────────────────

export const selectCurrentFolderId = (s: KnowledgeState): string | null =>
  s.currentFolderId;

export const selectViewMode = (s: KnowledgeState): ViewMode => s.viewMode;

export const selectSearchQuery = (s: KnowledgeState): string => s.searchQuery;

export const selectCanGoBack = (s: KnowledgeState): boolean =>
  s.historyIndex > 0;

export const selectCanGoForward = (s: KnowledgeState): boolean =>
  s.historyIndex < s.history.length - 1;

export const selectIsLoading = (s: KnowledgeState): boolean => s.isLoading;

export const selectError = (s: KnowledgeState): string | null => s.error;

export const selectFolderTree = (s: KnowledgeState): FolderWithChildren[] =>
  s.folderTree;

export const selectDocuments = (s: KnowledgeState): Document[] => s.documents;

export const selectCurrentFolder = (s: KnowledgeState): Folder | null => {
  if (!s.currentFolderId) return null;
  return s.folderMap.get(s.currentFolderId) ?? null;
};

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

// ── Store ─────────────────────────────────────────────────────────────────────

export const useKnowledgeStore = create<KnowledgeState & KnowledgeActions>(
  (set, get) => ({
    // ── initial state ──
    folderTree: [],
    folderMap: new Map(),
    documents: [],
    currentFolderId: null,
    history: [],
    historyIndex: -1,
    viewMode: "grid",
    searchQuery: "",
    isLoading: false,
    error: null,

    // ── data loading ──

    loadFolders: async () => {
      const api = window.workbench;
      if (!api) {
        set({ error: "Workbench API not available" });
        return;
      }

      set({ isLoading: true, error: null });

      try {
        const res = await api.listFolders();
        if (!res.ok) {
          set({ error: res.error.message, isLoading: false });
          return;
        }

        const { tree, flat } = res.data;
        const folderMap = new Map<string, Folder>();
        for (const folder of flat) {
          folderMap.set(folder.id, folder);
        }

        const { currentFolderId, history, historyIndex } = get();

        // If current folder no longer exists, reset to null.
        let newCurrentId = currentFolderId;
        if (newCurrentId && !folderMap.has(newCurrentId)) {
          newCurrentId = null;
        }

        // If no current folder selected, select first root folder
        let newHistory = history;
        let newHistoryIndex = historyIndex;

        if (!newCurrentId && tree.length > 0) {
          newCurrentId = tree[0].id;
          newHistory = [{ folderId: newCurrentId }];
          newHistoryIndex = 0;
        }

        set({
          folderTree: tree,
          folderMap,
          currentFolderId: newCurrentId,
          history: newHistory,
          historyIndex: newHistoryIndex,
          isLoading: false,
        });

        // Load documents for current folder
        if (newCurrentId) {
          get().loadDocuments(newCurrentId);
        }
      } catch (e) {
        const msg = e instanceof Error ? e.message : "Unknown error";
        set({ error: msg, isLoading: false });
      }
    },

    loadDocuments: async (folderId: string) => {
      const api = window.workbench;
      if (!api) return;

      try {
        const res = await api.listDocuments(folderId);
        if (res.ok) {
          set({ documents: res.data.documents });
        }
      } catch (e) {
        console.error("[useKnowledgeStore] loadDocuments error:", e);
      }
    },

    // ── navigation ──

    navigateTo: (folderId, pushHistory = true) => {
      const { history, historyIndex } = get();
      set({ currentFolderId: folderId, searchQuery: "", documents: [] });

      if (pushHistory) {
        const newHistory = history.slice(0, historyIndex + 1);
        newHistory.push({ folderId });
        set({ history: newHistory, historyIndex: historyIndex + 1 });
      }

      // Load documents for new folder
      get().loadDocuments(folderId);
    },

    goBack: () => {
      const { historyIndex, history } = get();
      if (historyIndex <= 0) return;
      const newIndex = historyIndex - 1;
      const folderId = history[newIndex].folderId;
      set({
        historyIndex: newIndex,
        currentFolderId: folderId,
        searchQuery: "",
        documents: [],
      });
      get().loadDocuments(folderId);
    },

    goForward: () => {
      const { historyIndex, history } = get();
      if (historyIndex >= history.length - 1) return;
      const newIndex = historyIndex + 1;
      const folderId = history[newIndex].folderId;
      set({
        historyIndex: newIndex,
        currentFolderId: folderId,
        searchQuery: "",
        documents: [],
      });
      get().loadDocuments(folderId);
    },

    // ── UI ──

    setViewMode: (mode) => set({ viewMode: mode }),

    setSearchQuery: (query) => set({ searchQuery: query }),

    setError: (error) => set({ error }),

    subscribeThumbnailUpdates: () => {
      const api = window.workbench;
      if (!api?.onThumbnailStatusChanged) return () => {};
      return api.onThumbnailStatusChanged((payload: ThumbnailStatusChangedPayload) => {
        const { currentFolderId } = get();
        if (payload.folderId === currentFolderId) {
          get().loadDocuments(payload.folderId);
        }
      });
    },

    // ── folder operations ──

    createFolder: async (name, parentId) => {
      const api = window.workbench;
      if (!api) return;

      const { currentFolderId, folderMap } = get();
      const safeCurrentFolderId =
        currentFolderId && folderMap.has(currentFolderId) ? currentFolderId : null;
      const targetParentId =
        parentId === undefined ? safeCurrentFolderId : parentId;

      try {
        const res = await api.createFolder(name, targetParentId);
        if (res.ok) {
          const createdFolderId = res.data.folder.id;
          await get().loadFolders();
          get().navigateTo(createdFolderId);
        } else {
          set({ error: res.error.message });
        }
      } catch (e) {
        const msg = e instanceof Error ? e.message : "Unknown error";
        set({ error: msg });
      }
    },

    renameFolder: async (folderId, newName) => {
      const api = window.workbench;
      if (!api) return;

      try {
        const res = await api.renameFolder(folderId, newName);
        if (res.ok) {
          await get().loadFolders();
        } else {
          set({ error: res.error.message });
        }
      } catch (e) {
        const msg = e instanceof Error ? e.message : "Unknown error";
        set({ error: msg });
      }
    },

    deleteFolder: async (folderId) => {
      const api = window.workbench;
      if (!api) return;

      try {
        const res = await api.deleteFolder(folderId);
        if (res.ok) {
          // If deleted folder was current, go to parent or first folder
          const { currentFolderId, folderMap, folderTree } = get();
          if (currentFolderId === folderId) {
            const folder = folderMap.get(folderId);
            const newCurrent = folder?.parentId ?? (folderTree[0]?.id || null);
            if (newCurrent) {
              get().navigateTo(newCurrent);
            }
          }
          await get().loadFolders();
        } else {
          set({ error: res.error.message });
        }
      } catch (e) {
        const msg = e instanceof Error ? e.message : "Unknown error";
        set({ error: msg });
      }
    },

    // ── document operations ──

    uploadDocuments: async () => {
      const api = window.workbench;
      if (!api) return;

      const { currentFolderId } = get();
      if (!currentFolderId) {
        set({ error: "No folder selected" });
        return;
      }

      try {
        set({ isLoading: true });
        const res = await api.uploadDocuments(currentFolderId);
        if (res.ok && res.data.documents.length > 0) {
          // Reload documents
          await get().loadDocuments(currentFolderId);
        } else if (!res.ok) {
          set({ error: res.error.message });
        }
        set({ isLoading: false });
      } catch (e) {
        const msg = e instanceof Error ? e.message : "Unknown error";
        set({ error: msg, isLoading: false });
      }
    },

    uploadFromPaths: async (filePaths: string[]) => {
      const api = window.workbench;
      if (!api) return;

      const { currentFolderId } = get();
      if (!currentFolderId) {
        set({ error: "No folder selected" });
        return;
      }

      try {
        set({ isLoading: true });
        const res = await api.uploadFromPaths(filePaths, currentFolderId);
        if (res.ok) {
          await get().loadDocuments(currentFolderId);
        } else {
          set({ error: res.error.message });
        }
        set({ isLoading: false });
      } catch (e) {
        const msg = e instanceof Error ? e.message : "Unknown error";
        set({ error: msg, isLoading: false });
      }
    },

    deleteDocument: async (documentId) => {
      const api = window.workbench;
      if (!api) return;

      try {
        const res = await api.deleteDocument(documentId);
        if (res.ok) {
          const { currentFolderId } = get();
          if (currentFolderId) {
            await get().loadDocuments(currentFolderId);
          }
        } else {
          set({ error: res.error.message });
        }
      } catch (e) {
        const msg = e instanceof Error ? e.message : "Unknown error";
        set({ error: msg });
      }
    },

    renameDocument: async (documentId, newName) => {
      const api = window.workbench;
      if (!api) return;

      try {
        const res = await api.renameDocument(documentId, newName);
        if (res.ok) {
          const { currentFolderId } = get();
          if (currentFolderId) {
            await get().loadDocuments(currentFolderId);
          }
        } else {
          set({ error: res.error.message });
        }
      } catch (e) {
        const msg = e instanceof Error ? e.message : "Unknown error";
        set({ error: msg });
      }
    },

    createDocumentFromText: async (folderId, originalName, content) => {
      const api = window.workbench;
      if (!api) return null;

      try {
        const res = await api.createDocumentFromText(folderId, originalName, content);
        if (!res.ok) {
          set({ error: res.error.message });
          return null;
        }

        const document = res.data.document;
        const { currentFolderId } = get();
        if (currentFolderId === folderId) {
          await get().loadDocuments(folderId);
        }

        return document;
      } catch (e) {
        const msg = e instanceof Error ? e.message : "Unknown error";
        set({ error: msg });
        return null;
      }
    },

    createDocumentFromNote: async (noteId, folderId) => {
      const api = window.workbench;
      if (!api) return null;

      try {
        const res = await api.createDocumentFromNote(noteId, folderId);
        if (!res.ok) {
          set({ error: res.error.message });
          return null;
        }

        const document = res.data.document;
        const { currentFolderId } = get();
        if (currentFolderId === folderId) {
          await get().loadDocuments(folderId);
        }

        return document;
      } catch (e) {
        const msg = e instanceof Error ? e.message : "Unknown error";
        set({ error: msg });
        return null;
      }
    },

    // ── chat ──

    submitQuery: (text) => {
      const { currentFolderId } = get();
      if (!text.trim()) return;
      // TODO: wire up to useChatStore / RAG pipeline
      console.log(
        "[useKnowledgeStore] submitQuery:",
        text,
        "in:",
        currentFolderId,
      );
    },
  }),
);
