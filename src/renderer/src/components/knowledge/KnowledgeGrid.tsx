import {
  FolderPlus,
  Upload,
  Trash2,
  ExternalLink,
  FolderOpen,
  Folder as FolderIcon,
  RefreshCw,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useMachine } from "@xstate/react";
import { KNOWLEDGE_WIKI_SPECIAL_FOLDER_ID } from "@/shared/ipc";
import {
  useKnowledgeActionsStore,
  useKnowledgeStore,
  findChildrenFolders,
  type Folder,
  type Document,
  type WikiFileEntry,
} from "../../store";
import { useTabStore } from "../../store/useTabStore";
import { createFolderSessionMachine } from "../../store/folderSessionMachine";
import KnowledgeCard, { type CardItem } from "./KnowledgeCard";
import KnowledgeModal from "./KnowledgeModal";
import { getLogger } from "../../lib/logger";

const logger = getLogger("knowledge.grid");

interface ContextMenuState {
  x: number;
  y: number;
  targetItem: CardItem | null;
}

export default function KnowledgeGrid() {
  const folderTree = useKnowledgeStore((s) => s.folderTree);
  const documents = useKnowledgeStore((s) => s.documents);
  const wikiFiles = useKnowledgeStore((s) => s.wikiFiles);
  const currentFolderId = useKnowledgeStore((s) => s.currentFolderId);
  const isWikiFolder = currentFolderId === KNOWLEDGE_WIKI_SPECIAL_FOLDER_ID;

  const openDocumentInTab = useTabStore((s) => s.openDocumentInTab);
  const openWebDocument = useKnowledgeActionsStore((s) => s.openWebDocument);
  const openWikiFileInPreview = useKnowledgeActionsStore((s) => s.openWikiFileInPreview);

  const items = useMemo(() => {
    const result: Array<{ type: "folder"; data: Folder } | { type: "document"; data: Document } | { type: "wiki-file"; data: WikiFileEntry }> = [];

    if (isWikiFolder) {
      for (const file of wikiFiles) {
        result.push({ type: "wiki-file", data: file });
      }
      return result;
    }

    const subfolders = findChildrenFolders(folderTree, currentFolderId);
    for (const folder of subfolders) {
      result.push({ type: "folder", data: folder });
    }

    for (const doc of documents) {
      result.push({ type: "document", data: doc });
    }

    return result;
  }, [folderTree, documents, wikiFiles, currentFolderId, isWikiFolder]);
  const searchQuery = useKnowledgeStore((s) => s.searchQuery);
  const isLoading = useKnowledgeStore((s) => s.isLoading);
  const navigateTo = useKnowledgeActionsStore((s) => s.navigateTo);
  const createFolder = useKnowledgeActionsStore((s) => s.createFolder);
  const uploadDocuments = useKnowledgeActionsStore((s) => s.uploadDocuments);
  const setError = useKnowledgeActionsStore((s) => s.setError);
  const deleteFolder = useKnowledgeActionsStore((s) => s.deleteFolder);
  const deleteDocument = useKnowledgeActionsStore((s) => s.deleteDocument);
  const retryWikiCompile = useKnowledgeActionsStore((s) => s.retryWikiCompile);
  const retryDocumentIngest = useKnowledgeActionsStore((s) => s.retryDocumentIngest);
  const error = useKnowledgeStore((s) => s.error);
  const pipelineStatusMap = useKnowledgeStore((s) => s.pipelineStatusMap);
  const performBootLoad = useKnowledgeActionsStore((s) => s.performBootLoad);
  const performNavigateTo = useKnowledgeActionsStore((s) => s.performNavigateTo);
  const performGoBack = useKnowledgeActionsStore((s) => s.performGoBack);
  const performGoForward = useKnowledgeActionsStore((s) => s.performGoForward);
  const performUploadDocuments = useKnowledgeActionsStore((s) => s.performUploadDocuments);
  const performUploadFromPaths = useKnowledgeActionsStore((s) => s.performUploadFromPaths);
  const subscribePipelineUpdates = useKnowledgeActionsStore((s) => s.subscribePipelineUpdates);
  const applyPipelinePush = useKnowledgeActionsStore((s) => s.applyPipelinePush);
  const markPendingUploads = useKnowledgeActionsStore((s) => s.markPendingUploads);
  const consumePendingUpload = useKnowledgeActionsStore((s) => s.consumePendingUpload);
  const shouldTrackPending = useKnowledgeActionsStore((s) => s.shouldTrackPending);
  const bindFolderSessionSend = useKnowledgeActionsStore((s) => s.bindFolderSessionSend);

  const folderSessionMachine = useMemo(
    () =>
      createFolderSessionMachine({
        bootLoad: performBootLoad,
        navigateTo: performNavigateTo,
        goBack: performGoBack,
        goForward: performGoForward,
        uploadDocuments: performUploadDocuments,
        uploadFromPaths: performUploadFromPaths,
        subscribePipeline: subscribePipelineUpdates,
        applyPipelinePush,
        markPendingUploads,
        consumePendingUpload,
        shouldTrackPending,
      }),
    [
      applyPipelinePush,
      consumePendingUpload,
      markPendingUploads,
      performBootLoad,
      performGoBack,
      performGoForward,
      performNavigateTo,
      performUploadDocuments,
      performUploadFromPaths,
      shouldTrackPending,
      subscribePipelineUpdates,
    ],
  );
  const [, sendFolderSession] = useMachine(folderSessionMachine);

  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [createDialogOpen, setCreateDialogOpen] = useState(false);
  const [createFolderName, setCreateFolderName] = useState("");
  const [deleteDialogItem, setDeleteDialogItem] = useState<CardItem | null>(null);
  const gridRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bindFolderSessionSend(sendFolderSession);
    sendFolderSession({ type: "BOOT" });
    return () => bindFolderSessionSend(null);
  }, [bindFolderSessionSend, sendFolderSession]);

  const filteredItems = useMemo(() => {
    if (!searchQuery.trim()) return items;
    const q = searchQuery.toLowerCase();
    return items.filter((item) => {
      if (item.type === "folder") {
        return item.data.name.toLowerCase().includes(q);
      }
      if (item.type === "document") {
        return item.data.originalName.toLowerCase().includes(q);
      }
      return item.data.title.toLowerCase().includes(q) || item.data.slug.toLowerCase().includes(q);
    });
  }, [items, searchQuery]);

  useEffect(() => {
    if (!contextMenu) return;
    const close = () => setContextMenu(null);
    window.addEventListener("click", close);
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("click", close);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
    };
  }, [contextMenu]);

  const handleGridContextMenu = useCallback((e: React.MouseEvent) => {
    if ((e.target as HTMLElement).closest("[data-kb-card='true']")) return;
    e.preventDefault();
    setContextMenu({ x: e.clientX, y: e.clientY, targetItem: null });
  }, []);

  const handleCardContextMenu = useCallback(
    (e: React.MouseEvent, item: CardItem) => {
      e.preventDefault();
      e.stopPropagation();
      setContextMenu({ x: e.clientX, y: e.clientY, targetItem: item });
    },
    [],
  );

  const handleClick = useCallback(
    (item: CardItem) => {
      if (item.type === "folder") {
        navigateTo(item.data.id);
        return;
      }

      if (item.type === "wiki-file") {
        void openWikiFileInPreview(item.data);
        return;
      }

      if (item.data.fileType === "web") {
        void openWebDocument(item.data.id);
        return;
      }

      openDocumentInTab(item.data.id, item.data.originalName);
    },
    [navigateTo, openDocumentInTab, openWebDocument, openWikiFileInPreview],
  );

  const handleDragOver = useCallback((e: React.DragEvent) => {
    if (isWikiFolder) return;
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(true);
  }, [isWikiFolder]);

  const handleDragLeave = useCallback((e: React.DragEvent) => {
    if (isWikiFolder) return;
    e.preventDefault();
    e.stopPropagation();
    const rect = gridRef.current?.getBoundingClientRect();
    if (rect) {
      const { clientX, clientY } = e;
      if (
        clientX < rect.left ||
        clientX > rect.right ||
        clientY < rect.top ||
        clientY > rect.bottom
      ) {
        setIsDragging(false);
      }
    }
  }, [isWikiFolder]);

  const handleDrop = useCallback(
    async (e: React.DragEvent) => {
      if (isWikiFolder) {
        e.preventDefault();
        setError("Wiki 特殊目录不支持上传文件。");
        return;
      }

      e.preventDefault();
      e.stopPropagation();
      setIsDragging(false);

      const files = Array.from(e.dataTransfer.files);
      const supportedFiles = files.filter((f) => {
        const ext = f.name.toLowerCase();
        return ext.endsWith(".pdf") || ext.endsWith(".md") || ext.endsWith(".markdown");
      });

      if (supportedFiles.length === 0) {
        logger.warn({}, "No supported files dropped");
        return;
      }

      const filePaths = supportedFiles.map((f) => (f as File & { path: string }).path);
      const uploadFromPaths = useKnowledgeActionsStore.getState().uploadFromPaths;
      if (!currentFolderId) {
        setError("请先创建并选择一个文件夹，然后再上传文件。");
        return;
      }
      await uploadFromPaths(filePaths);
    },
    [currentFolderId, setError, isWikiFolder],
  );

  const handleCreateFolderClick = useCallback(() => {
    setCreateFolderName("");
    setCreateDialogOpen(true);
    setContextMenu(null);
  }, []);

  const handleDeleteClick = useCallback(() => {
    if (!contextMenu?.targetItem) return;
    if (contextMenu.targetItem.type === "wiki-file") {
      setContextMenu(null);
      return;
    }
    setDeleteDialogItem(contextMenu.targetItem);
    setContextMenu(null);
  }, [contextMenu]);

  const submitCreateFolder = useCallback(async () => {
    const name = createFolderName.trim();
    if (!name) return;
    await createFolder(name);
    setCreateDialogOpen(false);
    setCreateFolderName("");
  }, [createFolder, createFolderName]);

  const submitDeleteItem = useCallback(async () => {
    if (!deleteDialogItem) return;
    if (deleteDialogItem.type === "folder") {
      await deleteFolder(deleteDialogItem.data.id);
    } else if (deleteDialogItem.type === "document") {
      await deleteDocument(deleteDialogItem.data.id);
    }
    setDeleteDialogItem(null);
  }, [deleteDialogItem, deleteDocument, deleteFolder]);

  const renderContextMenu = () => {
    if (!contextMenu) return null;

    const isOnItem = contextMenu.targetItem !== null;
    const isFolder = contextMenu.targetItem?.type === "folder";
    const isWikiFileItem = contextMenu.targetItem?.type === "wiki-file";
    const targetDoc =
      contextMenu.targetItem?.type === "document" ? contextMenu.targetItem.data : null;
    const wikiStatus = targetDoc ? pipelineStatusMap[targetDoc.id]?.wiki?.status : undefined;
    const wikiRetryVisible =
      !!targetDoc && wikiStatus !== "succeeded" && wikiStatus !== "compiling";
    const indexRetryVisible =
      !!targetDoc && pipelineStatusMap[targetDoc.id]?.index?.status === "failed";

    const x = Math.min(contextMenu.x, window.innerWidth - 200);
    const y = Math.min(contextMenu.y, window.innerHeight - 250);

    return (
      <div
        className="fixed z-[1000] min-w-[180px] rounded-lg border border-[var(--kb-menu-border)] bg-[var(--kb-menu-bg)] p-1 shadow-[0_8px_32px_rgba(0,0,0,0.3),0_2px_8px_rgba(0,0,0,0.15)] [animation:menu-in_120ms_ease-out] backdrop-blur-[20px] backdrop-saturate-[1.6]"
        style={{ left: x, top: y }}
        onClick={(e) => e.stopPropagation()}
      >
        {isOnItem ? (
          <>
            {isFolder && (
              <button
                className="flex w-full cursor-pointer items-center gap-2 rounded-[5px] border-0 bg-transparent px-2.5 py-[7px] text-left text-[13px] text-[var(--on-surface)] transition-[background,color] duration-75 hover:bg-[var(--kb-hover)]"
                onClick={() => {
                  const targetItem = contextMenu.targetItem;
                  if (!targetItem || targetItem.type !== "folder") {
                    setContextMenu(null);
                    return;
                  }
                  navigateTo(targetItem.data.id);
                  setContextMenu(null);
                }}
              >
                <FolderOpen size={15} />
                打开
              </button>
            )}
            {!isFolder && (
              <button
                className="flex w-full cursor-pointer items-center gap-2 rounded-[5px] border-0 bg-transparent px-2.5 py-[7px] text-left text-[13px] text-[var(--on-surface)] transition-[background,color] duration-75 hover:bg-[var(--kb-hover)]"
                onClick={() => {
                  const targetItem = contextMenu.targetItem;
                  if (!targetItem) {
                    setContextMenu(null);
                    return;
                  }

                  if (targetItem.type === "wiki-file") {
                    void openWikiFileInPreview(targetItem.data);
                  } else if (targetItem.type === "document") {
                    if (targetItem.data.fileType === "web") {
                      void openWebDocument(targetItem.data.id);
                    } else {
                      void openDocumentInTab(targetItem.data.id, targetItem.data.originalName);
                    }
                  }
                  setContextMenu(null);
                }}
              >
                <ExternalLink size={15} />
                打开
              </button>
            )}
            {wikiRetryVisible && targetDoc && (
              <button
                type="button"
                className="flex w-full cursor-pointer items-center gap-2 rounded-[5px] border-0 bg-transparent px-2.5 py-[7px] text-left text-[13px] text-[var(--on-surface)] transition-[background,color] duration-75 hover:bg-[var(--kb-hover)]"
                onClick={() => {
                  void retryWikiCompile(targetDoc.id);
                  setContextMenu(null);
                }}
              >
                <RefreshCw size={15} />
                {wikiStatus === "failed" ? "重新生成 Wiki" : "生成 Wiki"}
              </button>
            )}
            {indexRetryVisible && targetDoc && (
              <button
                type="button"
                className="flex w-full cursor-pointer items-center gap-2 rounded-[5px] border-0 bg-transparent px-2.5 py-[7px] text-left text-[13px] text-[var(--on-surface)] transition-[background,color] duration-75 hover:bg-[var(--kb-hover)]"
                onClick={() => {
                  void retryDocumentIngest(targetDoc.id);
                  setContextMenu(null);
                }}
              >
                <RefreshCw size={15} />
                重新索引
              </button>
            )}
            {!isWikiFileItem && (
              <button
                className="flex w-full cursor-pointer items-center gap-2 rounded-[5px] border-0 bg-transparent px-2.5 py-[7px] text-left text-[13px] text-[#ef4444] transition-[background,color] duration-75 hover:bg-[rgba(239,68,68,0.1)]"
                onClick={handleDeleteClick}
              >
                <Trash2 size={15} />
                删除
              </button>
            )}
          </>
        ) : (
          <>
            {!isWikiFolder && (
              <button
                className="flex w-full cursor-pointer items-center gap-2 rounded-[5px] border-0 bg-transparent px-2.5 py-[7px] text-left text-[13px] text-[var(--on-surface)] transition-[background,color] duration-75 hover:bg-[var(--kb-hover)]"
                onClick={handleCreateFolderClick}
              >
                <FolderPlus size={15} />
                新建文件夹
              </button>
            )}
            {!isWikiFolder && (
              <button
                className="flex w-full cursor-pointer items-center gap-2 rounded-[5px] border-0 bg-transparent px-2.5 py-[7px] text-left text-[13px] text-[var(--on-surface)] transition-[background,color] duration-75 hover:bg-[var(--kb-hover)]"
                onClick={() => {
                  if (!currentFolderId) {
                    setError("请先创建并选择一个文件夹，然后再上传文件。");
                    setContextMenu(null);
                    return;
                  }
                  uploadDocuments();
                  setContextMenu(null);
                }}
              >
                <Upload size={15} />
                上传文件
              </button>
            )}
          </>
        )}
      </div>
    );
  };

  if (isLoading && filteredItems.length === 0) {
    return (
      <div
        ref={gridRef}
        className="kb-grid-area flex-1 overflow-x-hidden overflow-y-auto px-4 pt-4 pb-[90px]"
      >
        <div className="flex h-full select-none flex-col items-center justify-center gap-4 text-[var(--on-surface-variant)] opacity-60">
          <div className="text-[15px] font-medium">加载中...</div>
        </div>
      </div>
    );
  }

  if (filteredItems.length === 0) {
    return (
      <div
        ref={gridRef}
        className={`kb-grid-area flex-1 overflow-x-hidden overflow-y-auto px-4 pt-4 pb-[90px] ${isDragging ? "relative dragging" : ""}`}
        onContextMenu={handleGridContextMenu}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
      >
        <div className="flex h-full select-none flex-col items-center justify-center gap-4 text-[var(--on-surface-variant)] opacity-60">
          <FolderIcon size={48} className="opacity-40" />
          <div className="text-[15px] font-medium">
            {searchQuery ? "没有找到匹配的内容" : isWikiFolder ? "暂无 Wiki 文件" : "此文件夹为空"}
          </div>
          <div className="text-[13px] opacity-80">
            {isWikiFolder
              ? "此目录展示 index 和业务 Wiki 文件"
              : currentFolderId
                ? "拖拽 PDF 或 Markdown 文件到此处上传"
                : "请先在左侧创建并选择一个文件夹，然后上传文件"}
          </div>
          {!searchQuery && !currentFolderId && (
            <button
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-[var(--kb-hover)] px-3 py-2 text-[13px] text-[var(--on-surface)] transition-colors hover:bg-[var(--kb-active)]"
              onClick={() => {
                setCreateFolderName("");
                setCreateDialogOpen(true);
              }}
            >
              <FolderPlus size={14} />
              新建文件夹
            </button>
          )}
          {error && <div className="mt-1 text-xs text-[#ef4444]">{error}</div>}
        </div>
        {isDragging && (
          <div className="absolute inset-0 z-[5] flex pointer-events-none flex-col items-center justify-center gap-3 rounded-xl border-2 border-dashed border-[var(--kb-accent)] bg-[color-mix(in_oklch,var(--on-surface),transparent_92%)] text-sm font-medium text-[var(--kb-accent)]">
            <Upload size={48} />
            <span>释放以上传文件</span>
          </div>
        )}
        {renderContextMenu()}
        <KnowledgeModal
          open={createDialogOpen}
          title="新建文件夹"
          inputValue={createFolderName}
          inputPlaceholder="请输入文件夹名称"
          onInputChange={setCreateFolderName}
          onInputEnter={() => void submitCreateFolder()}
          confirmText="创建"
          onConfirm={() => void submitCreateFolder()}
          onCancel={() => setCreateDialogOpen(false)}
        />
        <KnowledgeModal
          open={!!deleteDialogItem}
          title="删除确认"
          description={
            deleteDialogItem?.type === "folder"
              ? `确定要删除文件夹「${deleteDialogItem.data.name}」及其所有内容吗？`
              : deleteDialogItem?.type === "document"
                ? `确定要删除文件「${deleteDialogItem?.data.originalName ?? ""}」吗？`
                : ""
          }
          confirmText="删除"
          confirmVariant="danger"
          onConfirm={() => void submitDeleteItem()}
          onCancel={() => setDeleteDialogItem(null)}
        />
      </div>
    );
  }

  return (
    <div
      ref={gridRef}
      className={`kb-grid-area flex-1 overflow-x-hidden overflow-y-auto px-4 pt-4 pb-[90px] ${isDragging ? "relative dragging" : ""}`}
      onContextMenu={handleGridContextMenu}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      <div className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-4">
        {filteredItems.map((item) => (
          <KnowledgeCard
            key={item.type === "folder" ? `f-${item.data.id}` : item.type === "document" ? `d-${item.data.id}` : `w-${item.data.slug}`}
            item={item}
            onClick={handleClick}
            onContextMenu={handleCardContextMenu}
          />
        ))}
      </div>
      {isDragging && (
        <div className="absolute inset-0 z-[5] flex pointer-events-none flex-col items-center justify-center gap-3 rounded-xl border-2 border-dashed border-[var(--kb-accent)] bg-[color-mix(in_oklch,var(--on-surface),transparent_92%)] text-sm font-medium text-[var(--kb-accent)]">
          <Upload size={48} />
          <span>释放以上传文件</span>
        </div>
      )}
      {renderContextMenu()}
      <KnowledgeModal
        open={createDialogOpen}
        title="新建文件夹"
        inputValue={createFolderName}
        inputPlaceholder="请输入文件夹名称"
        onInputChange={setCreateFolderName}
        onInputEnter={() => void submitCreateFolder()}
        confirmText="创建"
        onConfirm={() => void submitCreateFolder()}
        onCancel={() => setCreateDialogOpen(false)}
      />
      <KnowledgeModal
        open={!!deleteDialogItem}
        title="删除确认"
        description={
          deleteDialogItem?.type === "folder"
            ? `确定要删除文件夹「${deleteDialogItem.data.name}」及其所有内容吗？`
            : deleteDialogItem?.type === "document"
              ? `确定要删除文件「${deleteDialogItem?.data.originalName ?? ""}」吗？`
              : ""
        }
        confirmText="删除"
        confirmVariant="danger"
        onConfirm={() => void submitDeleteItem()}
        onCancel={() => setDeleteDialogItem(null)}
      />
    </div>
  );
}
