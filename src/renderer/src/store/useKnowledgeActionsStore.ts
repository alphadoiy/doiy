import { create } from "zustand";
import type { Document, ThumbnailStatusChangedPayload } from "@/shared/ipc";
import { useKnowledgeDataStore } from "./useKnowledgeDataStore";
import { useKnowledgeNavigationStore } from "./useKnowledgeNavigationStore";
import { useKnowledgeUIStore, type ViewMode } from "./useKnowledgeUIStore";

interface KnowledgeActions {
  loadFolders: () => Promise<void>;
  loadDocuments: (folderId: string) => Promise<void>;

  navigateTo: (folderId: string, pushHistory?: boolean) => void;
  goBack: () => void;
  goForward: () => void;

  setViewMode: (mode: ViewMode) => void;
  setSearchQuery: (query: string) => void;
  setError: (error: string | null) => void;
  subscribeThumbnailUpdates: () => () => void;

  createFolder: (name: string, parentId?: string | null) => Promise<void>;
  renameFolder: (folderId: string, newName: string) => Promise<void>;
  deleteFolder: (folderId: string) => Promise<void>;

  uploadDocuments: () => Promise<void>;
  uploadFromPaths: (filePaths: string[]) => Promise<void>;
  deleteDocument: (documentId: string) => Promise<void>;
  renameDocument: (documentId: string, newName: string) => Promise<void>;
  createDocumentFromText: (folderId: string, originalName: string, content: string) => Promise<Document | null>;
  createDocumentFromNote: (noteId: string, folderId: string) => Promise<Document | null>;

  submitQuery: (text: string) => void;
}

export const useKnowledgeActionsStore = create<KnowledgeActions>((_set, get) => ({
  loadFolders: async () => {
    const api = window.workbench;
    if (!api) {
      useKnowledgeDataStore.setState({ error: "Workbench API not available" });
      return;
    }

    useKnowledgeDataStore.setState({ isLoading: true, error: null });

    try {
      const res = await api.listFolders();
      if (!res.ok) {
        useKnowledgeDataStore.setState({ error: res.error.message, isLoading: false });
        return;
      }

      const { tree, flat } = res.data;
      const folderMap = new Map<string, import("@/shared/ipc").Folder>();
      for (const folder of flat) {
        folderMap.set(folder.id, folder);
      }

      const { currentFolderId, history, historyIndex } = useKnowledgeNavigationStore.getState();

      let newCurrentId = currentFolderId;
      if (newCurrentId && !folderMap.has(newCurrentId)) {
        newCurrentId = null;
      }

      let newHistory = history;
      let newHistoryIndex = historyIndex;

      if (!newCurrentId && tree.length > 0) {
        newCurrentId = tree[0].id;
        newHistory = [{ folderId: newCurrentId }];
        newHistoryIndex = 0;
      }

      useKnowledgeDataStore.setState({
        folderTree: tree,
        folderMap,
        isLoading: false,
      });

      useKnowledgeNavigationStore.setState({
        currentFolderId: newCurrentId,
        history: newHistory,
        historyIndex: newHistoryIndex,
      });

      if (newCurrentId) {
        await get().loadDocuments(newCurrentId);
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Unknown error";
      useKnowledgeDataStore.setState({ error: msg, isLoading: false });
    }
  },

  loadDocuments: async (folderId: string) => {
    const api = window.workbench;
    if (!api) return;

    try {
      const res = await api.listDocuments(folderId);
      if (res.ok) {
        useKnowledgeDataStore.setState({ documents: res.data.documents });
      }
    } catch (e) {
      console.error("[useKnowledgeActionsStore] loadDocuments error:", e);
    }
  },

  navigateTo: (folderId, pushHistory = true) => {
    const { history, historyIndex } = useKnowledgeNavigationStore.getState();

    useKnowledgeNavigationStore.setState({ currentFolderId: folderId });
    useKnowledgeUIStore.setState({ searchQuery: "" });
    useKnowledgeDataStore.setState({ documents: [] });

    if (pushHistory) {
      const newHistory = history.slice(0, historyIndex + 1);
      newHistory.push({ folderId });
      useKnowledgeNavigationStore.setState({ history: newHistory, historyIndex: historyIndex + 1 });
    }

    void get().loadDocuments(folderId);
  },

  goBack: () => {
    const { historyIndex, history } = useKnowledgeNavigationStore.getState();
    if (historyIndex <= 0) return;

    const newIndex = historyIndex - 1;
    const folderId = history[newIndex].folderId;

    useKnowledgeNavigationStore.setState({ historyIndex: newIndex, currentFolderId: folderId });
    useKnowledgeUIStore.setState({ searchQuery: "" });
    useKnowledgeDataStore.setState({ documents: [] });

    void get().loadDocuments(folderId);
  },

  goForward: () => {
    const { historyIndex, history } = useKnowledgeNavigationStore.getState();
    if (historyIndex >= history.length - 1) return;

    const newIndex = historyIndex + 1;
    const folderId = history[newIndex].folderId;

    useKnowledgeNavigationStore.setState({ historyIndex: newIndex, currentFolderId: folderId });
    useKnowledgeUIStore.setState({ searchQuery: "" });
    useKnowledgeDataStore.setState({ documents: [] });

    void get().loadDocuments(folderId);
  },

  setViewMode: (mode) => useKnowledgeUIStore.setState({ viewMode: mode }),
  setSearchQuery: (query) => useKnowledgeUIStore.setState({ searchQuery: query }),
  setError: (error) => useKnowledgeDataStore.setState({ error }),

  subscribeThumbnailUpdates: () => {
    const api = window.workbench;
    if (!api?.onThumbnailStatusChanged) return () => {};

    return api.onThumbnailStatusChanged((payload: ThumbnailStatusChangedPayload) => {
      const { currentFolderId } = useKnowledgeNavigationStore.getState();
      if (payload.folderId === currentFolderId) {
        void get().loadDocuments(payload.folderId);
      }
    });
  },

  createFolder: async (name, parentId) => {
    const api = window.workbench;
    if (!api) return;

    const { currentFolderId } = useKnowledgeNavigationStore.getState();
    const { folderMap } = useKnowledgeDataStore.getState();
    const safeCurrentFolderId = currentFolderId && folderMap.has(currentFolderId) ? currentFolderId : null;
    const targetParentId = parentId === undefined ? safeCurrentFolderId : parentId;

    try {
      const res = await api.createFolder(name, targetParentId);
      if (res.ok) {
        const createdFolderId = res.data.folder.id;
        await get().loadFolders();
        get().navigateTo(createdFolderId);
      } else {
        useKnowledgeDataStore.setState({ error: res.error.message });
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Unknown error";
      useKnowledgeDataStore.setState({ error: msg });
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
        useKnowledgeDataStore.setState({ error: res.error.message });
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Unknown error";
      useKnowledgeDataStore.setState({ error: msg });
    }
  },

  deleteFolder: async (folderId) => {
    const api = window.workbench;
    if (!api) return;

    try {
      const res = await api.deleteFolder(folderId);
      if (res.ok) {
        const { currentFolderId } = useKnowledgeNavigationStore.getState();
        const { folderMap, folderTree } = useKnowledgeDataStore.getState();

        if (currentFolderId === folderId) {
          const folder = folderMap.get(folderId);
          const newCurrent = folder?.parentId ?? (folderTree[0]?.id || null);
          if (newCurrent) {
            get().navigateTo(newCurrent);
          }
        }
        await get().loadFolders();
      } else {
        useKnowledgeDataStore.setState({ error: res.error.message });
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Unknown error";
      useKnowledgeDataStore.setState({ error: msg });
    }
  },

  uploadDocuments: async () => {
    const api = window.workbench;
    if (!api) return;

    const { currentFolderId } = useKnowledgeNavigationStore.getState();
    if (!currentFolderId) {
      useKnowledgeDataStore.setState({ error: "No folder selected" });
      return;
    }

    try {
      useKnowledgeDataStore.setState({ isLoading: true });
      const res = await api.uploadDocuments(currentFolderId);
      if (res.ok && res.data.documents.length > 0) {
        await get().loadDocuments(currentFolderId);
      } else if (!res.ok) {
        useKnowledgeDataStore.setState({ error: res.error.message });
      }
      useKnowledgeDataStore.setState({ isLoading: false });
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Unknown error";
      useKnowledgeDataStore.setState({ error: msg, isLoading: false });
    }
  },

  uploadFromPaths: async (filePaths: string[]) => {
    const api = window.workbench;
    if (!api) return;

    const { currentFolderId } = useKnowledgeNavigationStore.getState();
    if (!currentFolderId) {
      useKnowledgeDataStore.setState({ error: "No folder selected" });
      return;
    }

    try {
      useKnowledgeDataStore.setState({ isLoading: true });
      const res = await api.uploadFromPaths(filePaths, currentFolderId);
      if (res.ok) {
        await get().loadDocuments(currentFolderId);
      } else {
        useKnowledgeDataStore.setState({ error: res.error.message });
      }
      useKnowledgeDataStore.setState({ isLoading: false });
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Unknown error";
      useKnowledgeDataStore.setState({ error: msg, isLoading: false });
    }
  },

  deleteDocument: async (documentId) => {
    const api = window.workbench;
    if (!api) return;

    try {
      const res = await api.deleteDocument(documentId);
      if (res.ok) {
        const { currentFolderId } = useKnowledgeNavigationStore.getState();
        if (currentFolderId) {
          await get().loadDocuments(currentFolderId);
        }
      } else {
        useKnowledgeDataStore.setState({ error: res.error.message });
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Unknown error";
      useKnowledgeDataStore.setState({ error: msg });
    }
  },

  renameDocument: async (documentId, newName) => {
    const api = window.workbench;
    if (!api) return;

    try {
      const res = await api.renameDocument(documentId, newName);
      if (res.ok) {
        const { currentFolderId } = useKnowledgeNavigationStore.getState();
        if (currentFolderId) {
          await get().loadDocuments(currentFolderId);
        }
      } else {
        useKnowledgeDataStore.setState({ error: res.error.message });
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Unknown error";
      useKnowledgeDataStore.setState({ error: msg });
    }
  },

  createDocumentFromText: async (folderId, originalName, content) => {
    const api = window.workbench;
    if (!api) return null;

    try {
      const res = await api.createDocumentFromText(folderId, originalName, content);
      if (!res.ok) {
        useKnowledgeDataStore.setState({ error: res.error.message });
        return null;
      }

      const document = res.data.document;
      const { currentFolderId } = useKnowledgeNavigationStore.getState();
      if (currentFolderId === folderId) {
        await get().loadDocuments(folderId);
      }

      return document;
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Unknown error";
      useKnowledgeDataStore.setState({ error: msg });
      return null;
    }
  },

  createDocumentFromNote: async (noteId, folderId) => {
    const api = window.workbench;
    if (!api) return null;

    try {
      const res = await api.createDocumentFromNote(noteId, folderId);
      if (!res.ok) {
        useKnowledgeDataStore.setState({ error: res.error.message });
        return null;
      }

      const document = res.data.document;
      const { currentFolderId } = useKnowledgeNavigationStore.getState();
      if (currentFolderId === folderId) {
        await get().loadDocuments(folderId);
      }

      return document;
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Unknown error";
      useKnowledgeDataStore.setState({ error: msg });
      return null;
    }
  },

  submitQuery: (text) => {
    const { currentFolderId } = useKnowledgeNavigationStore.getState();
    if (!text.trim()) return;
    console.log("[useKnowledgeActionsStore] submitQuery:", text, "in:", currentFolderId);
  },
}));
