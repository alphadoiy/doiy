import { create } from "zustand";
import { KNOWLEDGE_WIKI_SPECIAL_FOLDER_ID } from "@/shared/ipc";
import type {
  Document,
  DocumentIndexStatus,
  DocumentListResult,
  DocumentPipelineChangedPayload,
  DocumentsResult,
  FolderListResult,
  WikiCleanupScheduleResult,
  WikiFileEntry,
  WikiFileListResult,
} from "@/shared/ipc";
import { useKnowledgeStore, type DocumentPipelineSnapshot, type ViewMode } from "./useKnowledgeStore";
import { useTabStore } from "./useTabStore";
import { useKnowledgeQueryStore } from "./useKnowledgeQueryStore";
import { createDocumentFromNoteAndRefresh } from "./knowledgeDocumentActions";
import { getLogger } from "../lib/logger";

const logger = getLogger("knowledge.actions");

function isWikiSpecialFolder(folderId: string): boolean {
  return folderId === KNOWLEDGE_WIKI_SPECIAL_FOLDER_ID;
}

interface KnowledgeActions {
  loadFolders: () => Promise<FolderListResult | null>;
  loadDocuments: (folderId: string) => Promise<DocumentListResult | null>;
  loadWikiFiles: () => Promise<WikiFileListResult | null>;
  readWikiFile: (slug: string) => Promise<{ file: WikiFileEntry; content: string } | null>;
  saveWikiFile: (slug: string, content: string) => Promise<WikiFileEntry | null>;

  bindFolderSessionSend: (send: ((event: any) => void) | null) => void;
  navigateTo: (folderId: string, pushHistory?: boolean) => void;
  goBack: () => void;
  goForward: () => void;

  setViewMode: (mode: ViewMode) => void;
  setSearchQuery: (query: string) => void;
  setError: (error: string | null) => void;
  subscribePipelineUpdates: (callback: (payload: DocumentPipelineChangedPayload) => void) => () => void;
  applyPipelinePush: (payload: DocumentPipelineChangedPayload) => void;
  markPendingUploads: (documentIds: string[]) => void;
  consumePendingUpload: (documentId: string) => void;
  shouldTrackPending: (documentId: string) => boolean;

  performBootLoad: () => Promise<{
    folders: FolderListResult;
    currentFolderId: string | null;
    history: { folderId: string }[];
    historyIndex: number;
    isWikiFolder: boolean;
    documents: DocumentListResult | null;
    wikiFiles: WikiFileListResult | null;
  }>;
  performNavigateTo: (folderId: string, direction: "push" | "replace") => Promise<void>;
  performGoBack: () => Promise<void>;
  performGoForward: () => Promise<void>;
  performUploadDocuments: () => Promise<DocumentsResult>;
  performUploadFromPaths: (filePaths: string[]) => Promise<DocumentsResult>;

  retryWikiCompile: (documentId: string) => Promise<void>;
  retryDocumentIngest: (documentId: string) => Promise<void>;
  retryFailedWikiCleanup: () => Promise<void>;
  trackWikiCleanupScheduleResult: (result: WikiCleanupScheduleResult, fallbackDocumentId?: string) => void;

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
  openWikiFileInPreview: (file: WikiFileEntry) => Promise<void>;

  getThumbnailDataUrl: (documentId: string) => Promise<string | null>;
  regenerateThumbnail: (documentId: string) => Promise<void>;

  submitQuery: (text: string) => void;
}

let folderSessionSend: ((event: any) => void) | null = null;
const trackedWikiCleanupJobs = new Map<string, { sourceId: string; sourceName: string }>();
let cleanupWikiStatusListener: (() => void) | null = null;

function ensureWikiCleanupTracking(): void {
  if (cleanupWikiStatusListener) return;
  const api = window.workbench;
  if (!api?.onAgentTaskStatusChanged || !api.getAgentJob) return;

  cleanupWikiStatusListener = api.onAgentTaskStatusChanged(async (payload) => {
    if (payload.taskType !== "wiki_cleanup") return;
    const tracked = trackedWikiCleanupJobs.get(payload.jobId);
    if (!tracked) return;
    if (payload.status !== "succeeded" && payload.status !== "failed" && payload.status !== "cancelled") return;

    trackedWikiCleanupJobs.delete(payload.jobId);
    const jobRes = await api.getAgentJob(payload.jobId);
    if (!jobRes.ok) {
      useKnowledgeStore.setState({
        wikiCleanupRetryContext: {
          sourceId: tracked.sourceId,
          sourceName: tracked.sourceName,
          reason: "获取 Wiki 同步结果失败",
        },
      });
      return;
    }

    const resultStatus = typeof jobRes.data.job.result?.status === "string" ? jobRes.data.job.result.status : null;
    const isFailed = payload.status !== "succeeded" || resultStatus === "skipped";
    if (isFailed) {
      const reason = typeof jobRes.data.job.result?.message === "string"
        ? jobRes.data.job.result.message
        : "删除后 Wiki 同步未完成";
      useKnowledgeStore.setState({
        wikiCleanupRetryContext: {
          sourceId: tracked.sourceId,
          sourceName: tracked.sourceName,
          reason,
        },
      });
      return;
    }

    useKnowledgeStore.setState((state) => {
      if (state.wikiCleanupRetryContext?.sourceId !== tracked.sourceId) return {};
      return { wikiCleanupRetryContext: null };
    });
  });
}

function applyWikiCleanupScheduleResult(result: WikiCleanupScheduleResult, fallbackDocumentId?: string): void {
  if (!result.required) return;
  const sourceId = result.sourceId ?? fallbackDocumentId;
  if (!sourceId) return;
  const sourceName = result.sourceName ?? sourceId;

  if (result.queued && result.jobId) {
    ensureWikiCleanupTracking();
    trackedWikiCleanupJobs.set(result.jobId, { sourceId, sourceName });
    useKnowledgeStore.setState((state) => ({
      wikiCleanupRetryContext:
        state.wikiCleanupRetryContext?.sourceId === sourceId
          ? null
          : state.wikiCleanupRetryContext,
    }));
    return;
  }

  useKnowledgeStore.setState({
    wikiCleanupRetryContext: {
      sourceId,
      sourceName,
      reason: "删除后 Wiki 同步任务未成功创建",
    },
  });
}

function buildPipelineStatusMap(res: DocumentListResult): Record<string, DocumentPipelineSnapshot> {
  const map: Record<string, DocumentPipelineSnapshot> = {};
  for (const doc of res.documents) {
    map[doc.id] = {
      index: res.indexStatusByDocumentId[doc.id] ?? null,
      wiki: res.wikiStatusByDocumentId[doc.id] ?? null,
      thumbnail: {
        status: doc.thumbnailStatus ?? "pending",
        path: doc.thumbnailPath ?? null,
      },
    };
  }
  return map;
}

function mergeUploadedDocumentsIntoStore(documents: Document[]): void {
  if (documents.length === 0) return;
  useKnowledgeStore.setState((state) => {
    const existingById = new Map(state.documents.map((doc) => [doc.id, doc]));
    for (const doc of documents) {
      existingById.set(doc.id, doc);
    }
    const mergedDocuments = Array.from(existingById.values()).sort((a, b) => b.createdAt - a.createdAt);

    const nextPipeline = { ...state.pipelineStatusMap };
    for (const doc of documents) {
      const previous = nextPipeline[doc.id];
      nextPipeline[doc.id] = {
        index: previous?.index ?? null,
        wiki: previous?.wiki ?? null,
        thumbnail: previous?.thumbnail ?? {
          status: doc.thumbnailStatus ?? "pending",
          path: doc.thumbnailPath ?? null,
        },
      };
    }

    return {
      documents: mergedDocuments,
      pipelineStatusMap: nextPipeline,
    };
  });
}

export const useKnowledgeActionsStore = create<KnowledgeActions>((_set, get) => ({
  loadFolders: async () => {
    const api = window.workbench;
    if (!api) {
      useKnowledgeStore.setState({ error: "Workbench API not available" });
      return null;
    }

    useKnowledgeStore.setState({ isLoading: true, error: null });

    try {
      const res = await api.listFolders();
      if (!res.ok) {
        useKnowledgeStore.setState({ error: res.error.message, isLoading: false });
        return null;
      }

      const { tree, flat } = res.data;
      const folderMap = new Map<string, import("@/shared/ipc").Folder>();
      for (const folder of flat) {
        folderMap.set(folder.id, folder);
      }

      const { currentFolderId, history, historyIndex } = useKnowledgeStore.getState();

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

      useKnowledgeStore.setState({
        folderTree: tree,
        folderMap,
        isLoading: false,
      });

      useKnowledgeStore.setState({
        currentFolderId: newCurrentId,
        history: newHistory,
        historyIndex: newHistoryIndex,
      });

      return res.data;
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Unknown error";
      useKnowledgeStore.setState({ error: msg, isLoading: false });
      return null;
    }
  },

  loadDocuments: async (folderId: string) => {
    const api = window.workbench;
    if (!api) return null;

    try {
      const res = await api.listDocuments(folderId);
      if (res.ok) {
        useKnowledgeStore.setState((s) => {
          const nextPending = { ...s.pendingUploadByDocumentId };
          for (const id of Object.keys(res.data.indexStatusByDocumentId)) {
            if (res.data.indexStatusByDocumentId[id] != null) delete nextPending[id];
          }
          return {
            documents: res.data.documents,
            wikiFiles: [],
            pipelineStatusMap: buildPipelineStatusMap(res.data),
            pendingUploadByDocumentId: nextPending,
          };
        });
        return res.data;
      }
      useKnowledgeStore.setState({ error: res.error.message });
      return null;
    } catch (e) {
      logger.error({ err: e instanceof Error ? e.message : String(e), folderId }, "loadDocuments error");
      return null;
    }
  },

  loadWikiFiles: async () => {
    const api = window.workbench;
    if (!api) return null;

    try {
      const res = await api.listWikiFiles();
      if (res.ok) {
        useKnowledgeStore.setState({
          wikiFiles: res.data.files,
          documents: [],
          pipelineStatusMap: {},
          pendingUploadByDocumentId: {},
        });
        return res.data;
      }
      useKnowledgeStore.setState({ error: res.error.message });
      return null;
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Unknown error";
      useKnowledgeStore.setState({ error: msg });
      return null;
    }
  },

  readWikiFile: async (slug) => {
    const api = window.workbench;
    if (!api) {
      useKnowledgeStore.setState({ error: "Workbench API not available" });
      return null;
    }

    try {
      const res = await api.readWikiFile(slug);
      if (!res.ok) {
        useKnowledgeStore.setState({ error: res.error.message });
        return null;
      }
      return res.data;
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Unknown error";
      useKnowledgeStore.setState({ error: msg });
      return null;
    }
  },

  saveWikiFile: async (slug, content) => {
    const api = window.workbench;
    if (!api) {
      useKnowledgeStore.setState({ error: "Workbench API not available" });
      return null;
    }

    try {
      const res = await api.saveWikiFile(slug, content);
      if (!res.ok) {
        useKnowledgeStore.setState({ error: res.error.message });
        return null;
      }
      return res.data.file;
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Unknown error";
      useKnowledgeStore.setState({ error: msg });
      return null;
    }
  },

  bindFolderSessionSend: (send) => {
    folderSessionSend = send;
  },

  navigateTo: (folderId, pushHistory = true) => {
    if (folderSessionSend) {
      folderSessionSend({ type: "NAVIGATE", folderId, direction: pushHistory ? "push" : "replace" });
      return;
    }
    void get().performNavigateTo(folderId, pushHistory ? "push" : "replace");
  },

  goBack: () => {
    if (folderSessionSend) {
      folderSessionSend({ type: "GO_BACK" });
      return;
    }
    void get().performGoBack();
  },

  goForward: () => {
    if (folderSessionSend) {
      folderSessionSend({ type: "GO_FORWARD" });
      return;
    }
    void get().performGoForward();
  },

  setViewMode: (mode) => useKnowledgeStore.setState({ viewMode: mode }),
  setSearchQuery: (query) => useKnowledgeStore.setState({ searchQuery: query }),
  setError: (error) => useKnowledgeStore.setState({ error }),

  subscribePipelineUpdates: (callback) => {
    const api = window.workbench;
    if (!api?.onDocumentPipelineChanged) return () => {};
    return api.onDocumentPipelineChanged(callback);
  },

  applyPipelinePush: (payload) => {
    useKnowledgeStore.setState((state) => {
      const current = state.pipelineStatusMap[payload.documentId] ?? {
        index: null,
        wiki: null,
        thumbnail: null,
      };
      const nextSnapshot: DocumentPipelineSnapshot = {
        index: payload.index ?? current.index,
        wiki: payload.wiki ?? current.wiki,
        thumbnail: payload.thumbnail ?? current.thumbnail,
      };
      const nextDocuments = payload.thumbnail
        ? state.documents.map((doc) =>
            doc.id === payload.documentId
              ? { ...doc, thumbnailStatus: payload.thumbnail!.status, thumbnailPath: payload.thumbnail!.path ?? null }
              : doc,
          )
        : state.documents;
      return {
        pipelineStatusMap: {
          ...state.pipelineStatusMap,
          [payload.documentId]: nextSnapshot,
        },
        documents: nextDocuments,
      };
    });
  },

  markPendingUploads: (documentIds) => {
    useKnowledgeStore.setState((state) => {
      const next = { ...state.pendingUploadByDocumentId };
      for (const id of documentIds) next[id] = true;
      return { pendingUploadByDocumentId: next };
    });
  },

  consumePendingUpload: (documentId) => {
    useKnowledgeStore.setState((state) => {
      if (!state.pendingUploadByDocumentId[documentId]) return {};
      const next = { ...state.pendingUploadByDocumentId };
      delete next[documentId];
      return { pendingUploadByDocumentId: next };
    });
  },

  shouldTrackPending: (documentId) => {
    const snapshot = useKnowledgeStore.getState().pipelineStatusMap[documentId];
    return !snapshot?.index;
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
    const snapshot = useKnowledgeStore.getState().pipelineStatusMap[documentId]?.index ?? null;
    const now = Date.now();
    const optimistic: DocumentIndexStatus = snapshot
      ? { ...snapshot, status: "indexing", errorMessage: null, updatedAt: now }
      : {
          documentId,
          status: "indexing",
          chunkCount: 0,
          updatedAt: now,
        };
    useKnowledgeStore.setState((s) => ({
      pipelineStatusMap: {
        ...s.pipelineStatusMap,
        [documentId]: {
          index: optimistic,
          wiki: s.pipelineStatusMap[documentId]?.wiki ?? null,
          thumbnail: s.pipelineStatusMap[documentId]?.thumbnail ?? null,
        },
      },
    }));
    const res = await api.retryDocumentIngest(documentId);
    if (!res.ok) {
      logger.warn({ documentId, message: res.error.message }, "retryDocumentIngest failed");
      useKnowledgeStore.setState((s) => ({
        pipelineStatusMap: {
          ...s.pipelineStatusMap,
          [documentId]: {
            index: snapshot ?? null,
            wiki: s.pipelineStatusMap[documentId]?.wiki ?? null,
            thumbnail: s.pipelineStatusMap[documentId]?.thumbnail ?? null,
          },
        },
      }));
    }
  },

  retryFailedWikiCleanup: async () => {
    const api = window.workbench;
    if (!api?.startAgentJob) return;
    ensureWikiCleanupTracking();
    const retry = useKnowledgeStore.getState().wikiCleanupRetryContext;
    if (!retry) return;

    const res = await api.startAgentJob({
      taskType: "wiki_cleanup",
      payload: {
        sourceId: retry.sourceId,
        sourceName: retry.sourceName,
        trigger: "manual",
      },
    });

    if (!res.ok) {
      useKnowledgeStore.setState({
        wikiCleanupRetryContext: {
          sourceId: retry.sourceId,
          sourceName: retry.sourceName,
          reason: res.error.message,
        },
      });
      return;
    }

    trackedWikiCleanupJobs.set(res.data.job.id, {
      sourceId: retry.sourceId,
      sourceName: retry.sourceName,
    });
    useKnowledgeStore.setState({ wikiCleanupRetryContext: null });
  },

  trackWikiCleanupScheduleResult: (result, fallbackDocumentId) => {
    applyWikiCleanupScheduleResult(result, fallbackDocumentId);
  },

  createFolder: async (name, parentId) => {
    const api = window.workbench;
    if (!api) return;

    const { currentFolderId, folderMap } = useKnowledgeStore.getState();
    const safeCurrentFolderId = currentFolderId && folderMap.has(currentFolderId) ? currentFolderId : null;
    const targetParentId = parentId === undefined ? safeCurrentFolderId : parentId;

    try {
      const res = await api.createFolder(name, targetParentId);
      if (res.ok) {
        const createdFolderId = res.data.folder.id;
        await get().loadFolders();
        get().navigateTo(createdFolderId);
      } else {
        useKnowledgeStore.setState({ error: res.error.message });
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Unknown error";
      useKnowledgeStore.setState({ error: msg });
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
        useKnowledgeStore.setState({ error: res.error.message });
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Unknown error";
      useKnowledgeStore.setState({ error: msg });
    }
  },

  deleteFolder: async (folderId) => {
    const api = window.workbench;
    if (!api) return;

    try {
      const res = await api.deleteFolder(folderId);
      if (res.ok) {
        const { currentFolderId, folderMap, folderTree } = useKnowledgeStore.getState();

        if (currentFolderId === folderId) {
          const folder = folderMap.get(folderId);
          const newCurrent = folder?.parentId ?? (folderTree[0]?.id || null);
          if (newCurrent) {
            get().navigateTo(newCurrent);
          }
        }
        await get().loadFolders();
      } else {
        useKnowledgeStore.setState({ error: res.error.message });
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Unknown error";
      useKnowledgeStore.setState({ error: msg });
    }
  },

  uploadDocuments: async () => {
    if (folderSessionSend) {
      folderSessionSend({ type: "START_UPLOAD" });
      return;
    }
    await get().performUploadDocuments();
  },

  uploadFromPaths: async (filePaths: string[]) => {
    if (folderSessionSend) {
      folderSessionSend({ type: "START_UPLOAD_FROM_PATHS", filePaths });
      return;
    }
    await get().performUploadFromPaths(filePaths);
  },

  deleteDocument: async (documentId) => {
    const api = window.workbench;
    if (!api) return;
    try {
      const res = await api.deleteDocument(documentId);
      if (res.ok) {
        if (res.data.wikiCleanup) applyWikiCleanupScheduleResult(res.data.wikiCleanup, documentId);
        useKnowledgeStore.setState((state) => {
          const { [documentId]: _removedPipeline, ...nextPipelineStatusMap } = state.pipelineStatusMap;
          const { [documentId]: _removedPending, ...nextPendingUploads } = state.pendingUploadByDocumentId;
          return {
            pipelineStatusMap: nextPipelineStatusMap,
            pendingUploadByDocumentId: nextPendingUploads,
          };
        });
        const { currentFolderId } = useKnowledgeStore.getState();
        if (currentFolderId && !isWikiSpecialFolder(currentFolderId)) {
          await get().loadDocuments(currentFolderId);
        }
      } else {
        useKnowledgeStore.setState({ error: res.error.message });
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Unknown error";
      useKnowledgeStore.setState({ error: msg });
    }
  },

  renameDocument: async (documentId, newName) => {
    const api = window.workbench;
    if (!api) return;

    try {
      const res = await api.renameDocument(documentId, newName);
      if (res.ok) {
        const { currentFolderId } = useKnowledgeStore.getState();
        if (currentFolderId && !isWikiSpecialFolder(currentFolderId)) {
          await get().loadDocuments(currentFolderId);
        }
      } else {
        useKnowledgeStore.setState({ error: res.error.message });
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Unknown error";
      useKnowledgeStore.setState({ error: msg });
    }
  },

  createDocumentFromText: async (folderId, originalName, content) => {
    const api = window.workbench;
    if (!api) return null;

    try {
      const res = await api.createDocumentFromText(folderId, originalName, content);
      if (!res.ok) {
        useKnowledgeStore.setState({ error: res.error.message });
        return null;
      }

      const document = res.data.document;
      const { currentFolderId } = useKnowledgeStore.getState();
      if (currentFolderId === folderId && !isWikiSpecialFolder(folderId)) {
        await get().loadDocuments(folderId);
      }

      return document;
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Unknown error";
      useKnowledgeStore.setState({ error: msg });
      return null;
    }
  },

  createDocumentFromNote: async (noteId, folderId) => {
    return createDocumentFromNoteAndRefresh({
      noteId,
      folderId,
      setError: (message) => {
        useKnowledgeStore.setState({ error: message });
      },
      loadDocuments: get().loadDocuments,
      getCurrentFolderId: () => useKnowledgeStore.getState().currentFolderId,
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
          useKnowledgeStore.setState({ error: "Twitter/X 链接导入暂未支持，接口已预留。" });
          return null;
        }
      }

      const res = await api.createDocumentFromWebLink(folderId, parsed.toString());
      if (!res.ok) {
        useKnowledgeStore.setState({ error: res.error.message });
        return null;
      }

      const document = res.data.document;
      const { currentFolderId } = useKnowledgeStore.getState();
      if (currentFolderId === folderId && !isWikiSpecialFolder(folderId)) {
        await get().loadDocuments(folderId);
      }

      return document;
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Unknown error";
      useKnowledgeStore.setState({ error: msg === "Invalid URL" ? "请输入有效的网页链接。" : msg });
      return null;
    }
  },

  openWebDocument: async (documentId) => {
    const api = window.workbench;
    if (!api) return;

    try {
      const res = await api.openWebDocument(documentId);
      if (!res.ok) {
        useKnowledgeStore.setState({ error: res.error.message });
        return;
      }

      const { url } = res.data;
      const { documents } = useKnowledgeStore.getState();
      const doc = documents.find((d) => d.id === documentId);
      const tabTitle = doc?.originalName ?? "网页";
      await useTabStore.getState().openWebLinkInTab(url, tabTitle);
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Unknown error";
      useKnowledgeStore.setState({ error: msg });
    }
  },

  openWikiFileInPreview: async (file) => {
    await useTabStore.getState().openWikiFilePreviewTab(file.slug, file.title);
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
        useKnowledgeStore.setState({ error: res.error.message });
        return;
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Unknown error";
      useKnowledgeStore.setState({ error: msg });
    }
  },

  submitQuery: (text: string) => {
    const trimmed = text.trim();
    if (!trimmed) return;

    const { currentFolderId, documents } = useKnowledgeStore.getState();

    const contextDocumentIds = currentFolderId && !isWikiSpecialFolder(currentFolderId)
      ? documents.map((document) => document.id)
      : undefined;

    void useKnowledgeQueryStore.getState().submitPrompt(trimmed, {
      contextDocumentIds,
      mode: contextDocumentIds && contextDocumentIds.length > 0 ? "focused" : "global",
    });
  },

  performBootLoad: async () => {
    const folders = await get().loadFolders();
    if (!folders) {
      return {
        folders: { tree: [], flat: [] },
        currentFolderId: null,
        history: [],
        historyIndex: -1,
        isWikiFolder: false,
        documents: null,
        wikiFiles: null,
      };
    }
    const { currentFolderId, history, historyIndex } = useKnowledgeStore.getState();
    if (!currentFolderId) {
      return { folders, currentFolderId, history, historyIndex, isWikiFolder: false, documents: null, wikiFiles: null };
    }
    if (isWikiSpecialFolder(currentFolderId)) {
      const wikiFiles = await get().loadWikiFiles();
      return { folders, currentFolderId, history, historyIndex, isWikiFolder: true, documents: null, wikiFiles };
    }
    const documents = await get().loadDocuments(currentFolderId);
    return { folders, currentFolderId, history, historyIndex, isWikiFolder: false, documents, wikiFiles: null };
  },

  performNavigateTo: async (folderId, direction) => {
    const { history, historyIndex } = useKnowledgeStore.getState();
    useKnowledgeStore.setState({
      currentFolderId: folderId,
      searchQuery: "",
      documents: [],
      wikiFiles: [],
      pipelineStatusMap: {},
      pendingUploadByDocumentId: {},
    });
    if (direction === "push") {
      const newHistory = history.slice(0, historyIndex + 1);
      newHistory.push({ folderId });
      useKnowledgeStore.setState({ history: newHistory, historyIndex: historyIndex + 1 });
    }
    if (isWikiSpecialFolder(folderId)) {
      await get().loadWikiFiles();
      return;
    }
    await get().loadDocuments(folderId);
  },

  performGoBack: async () => {
    const { historyIndex, history } = useKnowledgeStore.getState();
    if (historyIndex <= 0) return;
    const newIndex = historyIndex - 1;
    const folderId = history[newIndex].folderId;
    useKnowledgeStore.setState({
      historyIndex: newIndex,
      currentFolderId: folderId,
      searchQuery: "",
      documents: [],
      wikiFiles: [],
      pipelineStatusMap: {},
      pendingUploadByDocumentId: {},
    });
    if (isWikiSpecialFolder(folderId)) {
      await get().loadWikiFiles();
      return;
    }
    await get().loadDocuments(folderId);
  },

  performGoForward: async () => {
    const { historyIndex, history } = useKnowledgeStore.getState();
    if (historyIndex >= history.length - 1) return;
    const newIndex = historyIndex + 1;
    const folderId = history[newIndex].folderId;
    useKnowledgeStore.setState({
      historyIndex: newIndex,
      currentFolderId: folderId,
      searchQuery: "",
      documents: [],
      wikiFiles: [],
      pipelineStatusMap: {},
      pendingUploadByDocumentId: {},
    });
    if (isWikiSpecialFolder(folderId)) {
      await get().loadWikiFiles();
      return;
    }
    await get().loadDocuments(folderId);
  },

  performUploadDocuments: async () => {
    const api = window.workbench;
    if (!api) throw new Error("Workbench API not available");
    const { currentFolderId } = useKnowledgeStore.getState();
    if (!currentFolderId) throw new Error("No folder selected");
    useKnowledgeStore.setState({ isLoading: true });
    try {
      const res = await api.uploadDocuments(currentFolderId);
      if (!res.ok) throw new Error(res.error.message);
      mergeUploadedDocumentsIntoStore(res.data.documents);
      return res.data;
    } finally {
      useKnowledgeStore.setState({ isLoading: false });
    }
  },

  performUploadFromPaths: async (filePaths) => {
    const api = window.workbench;
    if (!api) throw new Error("Workbench API not available");
    const { currentFolderId } = useKnowledgeStore.getState();
    if (!currentFolderId) throw new Error("No folder selected");
    useKnowledgeStore.setState({ isLoading: true });
    try {
      const res = await api.uploadFromPaths(filePaths, currentFolderId);
      if (!res.ok) throw new Error(res.error.message);
      mergeUploadedDocumentsIntoStore(res.data.documents);
      return res.data;
    } finally {
      useKnowledgeStore.setState({ isLoading: false });
    }
  },
}));
