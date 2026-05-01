import { create } from "zustand";
import { KNOWLEDGE_WIKI_SPECIAL_FOLDER_ID } from "@/shared/ipc";
import type { Document, DocumentIndexStatus, ThumbnailStatusChangedPayload, WikiFileEntry } from "@/shared/ipc";
import { useKnowledgeDataStore } from "./useKnowledgeDataStore";
import { useKnowledgeNavigationStore } from "./useKnowledgeNavigationStore";
import { useKnowledgeUIStore, type ViewMode } from "./useKnowledgeUIStore";
import { useTabStore } from "./useTabStore";
import { useKnowledgeQueryStore } from "./useKnowledgeQueryStore";
import { createDocumentFromNoteAndRefresh } from "./knowledgeDocumentActions";
import { getLogger } from "../lib/logger";

const logger = getLogger("knowledge.actions");

function isWikiSpecialFolder(folderId: string): boolean {
  return folderId === KNOWLEDGE_WIKI_SPECIAL_FOLDER_ID;
}

interface KnowledgeActions {
  loadFolders: () => Promise<void>;
  loadDocuments: (folderId: string) => Promise<void>;
  loadWikiFiles: () => Promise<void>;
  readWikiFile: (slug: string) => Promise<{ file: WikiFileEntry; content: string } | null>;
  saveWikiFile: (slug: string, content: string) => Promise<WikiFileEntry | null>;

  navigateTo: (folderId: string, pushHistory?: boolean) => void;
  goBack: () => void;
  goForward: () => void;

  setViewMode: (mode: ViewMode) => void;
  setSearchQuery: (query: string) => void;
  setError: (error: string | null) => void;
  subscribeThumbnailUpdates: () => () => void;
  subscribeIndexStatusUpdates: (callback: (payload: import("@/shared/ipc").DocumentIndexStatusChangedPayload) => void) => () => void;
  subscribeWikiStatusUpdates: (callback: (payload: import("@/shared/ipc").DocumentWikiStatusChangedPayload) => void) => () => void;

  retryWikiCompile: (documentId: string) => Promise<void>;
  retryDocumentIngest: (documentId: string) => Promise<void>;

  createFolder: (name: string, parentId?: string | null) => Promise<void>;
  renameFolder: (folderId: string, newName: string) => Promise<void>;
  deleteFolder: (folderId: string) => Promise<void>;

  uploadDocuments: () => Promise<void>;
  uploadFromPaths: (filePaths: string[]) => Promise<void>;
  deleteDocument: (documentId: string) => Promise<void>;
  renameDocument: (documentId: string, newName: string) => Promise<void>;
  createDocumentFromText: (folderId: string, originalName: string, content: string) => Promise<Document | null>;
  createDocumentFromNote: (noteId: string, folderId: string) => Promise<Document | null>;
  createDocumentFromWebLink: (folderId: string, url: string) => Promise<Document | null>;
  openWebDocument: (documentId: string) => Promise<void>;
  openWikiFileInEditor: (file: WikiFileEntry) => Promise<void>;

  getThumbnailDataUrl: (documentId: string) => Promise<string | null>;
  regenerateThumbnail: (documentId: string) => Promise<void>;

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

      const defaultFolder = tree.find((folder) => !isWikiSpecialFolder(folder.id));
      if (!newCurrentId && defaultFolder) {
        newCurrentId = defaultFolder.id;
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
        if (isWikiSpecialFolder(newCurrentId)) {
          await get().loadWikiFiles();
        } else {
          await get().loadDocuments(newCurrentId);
        }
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
        const indexMap = res.data.indexStatusByDocumentId
        const prevUpload = useKnowledgeDataStore.getState().uploadProcessingByDocumentId
        const nextUpload = { ...prevUpload }
        for (const id of Object.keys(indexMap)) {
          if (indexMap[id] != null) delete nextUpload[id]
        }
        useKnowledgeDataStore.setState({
          documents: res.data.documents,
          wikiFiles: [],
          documentIndexStatusMap: indexMap,
          documentWikiStatusMap: res.data.wikiStatusByDocumentId,
          uploadProcessingByDocumentId: nextUpload,
        });
      }
    } catch (e) {
      logger.error({ err: e instanceof Error ? e.message : String(e), folderId }, "loadDocuments error");
    }
  },

  loadWikiFiles: async () => {
    const api = window.workbench;
    if (!api) return;

    try {
      const res = await api.listWikiFiles();
      if (res.ok) {
        useKnowledgeDataStore.setState({
          wikiFiles: res.data.files,
          documents: [],
          documentIndexStatusMap: {},
          documentWikiStatusMap: {},
          uploadProcessingByDocumentId: {},
        });
      } else {
        useKnowledgeDataStore.setState({ error: res.error.message });
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Unknown error";
      useKnowledgeDataStore.setState({ error: msg });
    }
  },

  readWikiFile: async (slug) => {
    const api = window.workbench;
    if (!api) {
      useKnowledgeDataStore.setState({ error: "Workbench API not available" });
      return null;
    }

    try {
      const res = await api.readWikiFile(slug);
      if (!res.ok) {
        useKnowledgeDataStore.setState({ error: res.error.message });
        return null;
      }
      return res.data;
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Unknown error";
      useKnowledgeDataStore.setState({ error: msg });
      return null;
    }
  },

  saveWikiFile: async (slug, content) => {
    const api = window.workbench;
    if (!api) {
      useKnowledgeDataStore.setState({ error: "Workbench API not available" });
      return null;
    }

    try {
      const res = await api.saveWikiFile(slug, content);
      if (!res.ok) {
        useKnowledgeDataStore.setState({ error: res.error.message });
        return null;
      }
      return res.data.file;
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Unknown error";
      useKnowledgeDataStore.setState({ error: msg });
      return null;
    }
  },

  navigateTo: (folderId, pushHistory = true) => {
    const { history, historyIndex } = useKnowledgeNavigationStore.getState();

    useKnowledgeNavigationStore.setState({ currentFolderId: folderId });
    useKnowledgeUIStore.setState({ searchQuery: "" });
    useKnowledgeDataStore.setState({
      documents: [],
      wikiFiles: [],
      documentIndexStatusMap: {},
      documentWikiStatusMap: {},
      uploadProcessingByDocumentId: {},
    });

    if (pushHistory) {
      const newHistory = history.slice(0, historyIndex + 1);
      newHistory.push({ folderId });
      useKnowledgeNavigationStore.setState({ history: newHistory, historyIndex: historyIndex + 1 });
    }

    if (isWikiSpecialFolder(folderId)) {
      void get().loadWikiFiles();
      return;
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
    useKnowledgeDataStore.setState({
      documents: [],
      wikiFiles: [],
      documentIndexStatusMap: {},
      documentWikiStatusMap: {},
      uploadProcessingByDocumentId: {},
    });

    if (isWikiSpecialFolder(folderId)) {
      void get().loadWikiFiles();
      return;
    }

    void get().loadDocuments(folderId);
  },

  goForward: () => {
    const { historyIndex, history } = useKnowledgeNavigationStore.getState();
    if (historyIndex >= history.length - 1) return;

    const newIndex = historyIndex + 1;
    const folderId = history[newIndex].folderId;

    useKnowledgeNavigationStore.setState({ historyIndex: newIndex, currentFolderId: folderId });
    useKnowledgeUIStore.setState({ searchQuery: "" });
    useKnowledgeDataStore.setState({
      documents: [],
      wikiFiles: [],
      documentIndexStatusMap: {},
      documentWikiStatusMap: {},
      uploadProcessingByDocumentId: {},
    });

    if (isWikiSpecialFolder(folderId)) {
      void get().loadWikiFiles();
      return;
    }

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
      if (payload.folderId === currentFolderId && currentFolderId && !isWikiSpecialFolder(currentFolderId)) {
        void get().loadDocuments(payload.folderId);
      }
    });
  },

  subscribeIndexStatusUpdates: (callback) => {
    const api = window.workbench;
    if (!api?.onDocumentIndexStatusChanged) return () => {};
    return api.onDocumentIndexStatusChanged(callback);
  },

  subscribeWikiStatusUpdates: (callback) => {
    const api = window.workbench;
    if (!api?.onDocumentWikiStatusChanged) return () => {};
    return api.onDocumentWikiStatusChanged(callback);
  },

  retryWikiCompile: async (documentId) => {
    const api = window.workbench;
    if (!api?.retryWikiCompile) return;
    const res = await api.retryWikiCompile(documentId);
    if (!res.ok) {
      logger.warn({ documentId, message: res.error.message }, "retryWikiCompile failed");
    }
  },

  retryDocumentIngest: async (documentId) => {
    const api = window.workbench;
    if (!api?.retryDocumentIngest) return;
    const snapshot = useKnowledgeDataStore.getState().documentIndexStatusMap[documentId];
    const now = Date.now();
    const optimistic: DocumentIndexStatus = snapshot
      ? { ...snapshot, status: "indexing", errorMessage: null, updatedAt: now }
      : {
          documentId,
          status: "indexing",
          chunkCount: 0,
          updatedAt: now,
        };
    useKnowledgeDataStore.setState((s) => ({
      documentIndexStatusMap: {
        ...s.documentIndexStatusMap,
        [documentId]: optimistic,
      },
    }));
    const res = await api.retryDocumentIngest(documentId);
    if (!res.ok) {
      logger.warn({ documentId, message: res.error.message }, "retryDocumentIngest failed");
      useKnowledgeDataStore.setState((s) => ({
        documentIndexStatusMap: {
          ...s.documentIndexStatusMap,
          [documentId]: snapshot ?? null,
        },
      }));
    }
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
        const ids = res.data.documents.map((d) => d.id)
        useKnowledgeDataStore.setState((s) => {
          const next = { ...s.uploadProcessingByDocumentId }
          for (const id of ids) next[id] = true
          return { uploadProcessingByDocumentId: next }
        })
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
        const ids = res.data.documents.map((d) => d.id)
        useKnowledgeDataStore.setState((s) => {
          const next = { ...s.uploadProcessingByDocumentId }
          for (const id of ids) next[id] = true
          return { uploadProcessingByDocumentId: next }
        })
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
        if (currentFolderId && !isWikiSpecialFolder(currentFolderId)) {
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
        if (currentFolderId && !isWikiSpecialFolder(currentFolderId)) {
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
      if (currentFolderId === folderId && !isWikiSpecialFolder(folderId)) {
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
    return createDocumentFromNoteAndRefresh({
      noteId,
      folderId,
      setError: (message) => {
        useKnowledgeDataStore.setState({ error: message });
      },
      loadDocuments: get().loadDocuments,
      getCurrentFolderId: () => useKnowledgeNavigationStore.getState().currentFolderId,
    });
  },

  createDocumentFromWebLink: async (folderId, url) => {
    const api = window.workbench;
    if (!api) return null;

    try {
      const parsed = new URL(url);
      const host = parsed.hostname.toLowerCase();
      const isTwitter = host === "twitter.com" || host === "www.twitter.com" || host === "x.com" || host === "www.x.com";

      if (isTwitter) {
        const prepareRes = await api.prepareTwitterImport(parsed.toString());
        if (!prepareRes.ok || !prepareRes.data.supported) {
          useKnowledgeDataStore.setState({ error: "Twitter/X 链接导入暂未支持，接口已预留。" });
          return null;
        }
      }

      const res = await api.createDocumentFromWebLink(folderId, parsed.toString());
      if (!res.ok) {
        useKnowledgeDataStore.setState({ error: res.error.message });
        return null;
      }

      const document = res.data.document;
      const { currentFolderId } = useKnowledgeNavigationStore.getState();
      if (currentFolderId === folderId && !isWikiSpecialFolder(folderId)) {
        await get().loadDocuments(folderId);
      }

      return document;
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Unknown error";
      useKnowledgeDataStore.setState({ error: msg === "Invalid URL" ? "请输入有效的网页链接。" : msg });
      return null;
    }
  },

  openWebDocument: async (documentId) => {
    const api = window.workbench;
    if (!api) return;

    try {
      const res = await api.openWebDocument(documentId);
      if (!res.ok) {
        useKnowledgeDataStore.setState({ error: res.error.message });
        return;
      }

      const { url } = res.data;
      const { documents } = useKnowledgeDataStore.getState();
      const doc = documents.find((d) => d.id === documentId);
      const tabTitle = doc?.originalName ?? "网页";
      await useTabStore.getState().openWebLinkInTab(url, tabTitle);
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Unknown error";
      useKnowledgeDataStore.setState({ error: msg });
    }
  },

  openWikiFileInEditor: async (file) => {
    await useTabStore.getState().openWikiFileEditorTab(file.slug, file.title);
  },

  getThumbnailDataUrl: async (documentId: string): Promise<string | null> => {
    const api = window.workbench;
    if (!api) return null;
    try {
      const res = await api.getThumbnailPath(documentId);
      if (!res.ok) return null;
      if (res.data.dataUrl) return res.data.dataUrl;
      const normalizedPath = res.data.path.replaceAll("\\", "/");
      return encodeURI(`file://${normalizedPath}`);
    } catch {
      return null;
    }
  },

  regenerateThumbnail: async (documentId: string) => {
    const api = window.workbench;
    if (!api) return;

    try {
      const res = await api.regenerateThumbnail(documentId);
      if (!res.ok) {
        useKnowledgeDataStore.setState({ error: res.error.message });
        return;
      }

      const { currentFolderId } = useKnowledgeNavigationStore.getState();
      if (currentFolderId && !isWikiSpecialFolder(currentFolderId)) {
        await get().loadDocuments(currentFolderId);
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Unknown error";
      useKnowledgeDataStore.setState({ error: msg });
    }
  },

  submitQuery: (text: string) => {
    const trimmed = text.trim();
    if (!trimmed) return;

    const { currentFolderId } = useKnowledgeNavigationStore.getState();
    const { documents } = useKnowledgeDataStore.getState();

    const contextDocumentIds = currentFolderId && !isWikiSpecialFolder(currentFolderId)
      ? documents.map((document) => document.id)
      : undefined;

    void useKnowledgeQueryStore.getState().submitPrompt(trimmed, {
      contextDocumentIds,
      mode: contextDocumentIds && contextDocumentIds.length > 0 ? "focused" : "global",
    });
  },
}));
