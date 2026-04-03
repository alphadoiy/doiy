export {
  useWindowStore,
  selectIsPinned,
  selectIsMac,
  selectIsElectronEnv,
  selectIsDark,
} from "./useWindowStore";
export type { WindowControlAction } from "./useWindowStore";

export {
  useTabStore,
  selectActiveTab,
  selectActiveTabId,
  selectActiveSidebarItem,
  selectActiveViewerDocId,
  selectTabs,
} from "./useTabStore";
export type { Tab, SidebarItemId } from "./useTabStore";

export {
  useKnowledgeStore,
  selectCurrentFolderId,
  selectViewMode,
  selectSearchQuery,
  selectCanGoBack,
  selectCanGoForward,
  selectFolderTree,
  selectDocuments,
  selectCurrentFolder,
  selectIsLoading,
  selectError,
  findChildrenFolders,
  buildBreadcrumb,
} from "./useKnowledgeStore";
export type {
  ViewMode,
  Folder,
  FolderWithChildren,
  Document,
} from "./useKnowledgeStore";

export {
  useDocumentViewerStore,
  selectCurrentDocId,
  selectDocument,
  selectContent,
  selectMimeType,
  selectIsLoading as selectViewerIsLoading,
  selectError as selectViewerError,
  selectSelection,
  selectFileType,
} from "./useDocumentViewerStore";
export type {
  FileType,
  ViewerDocument,
  SelectionInfo,
} from "./useDocumentViewerStore";

export {
  useNotesStore,
  selectCurrentNote,
  selectNotesList,
  selectIsLoading as selectNotesIsLoading,
  selectNotesError,
} from "./useNotesStore";

export {
  createNotesWorkflowMachine,
  getNotesWorkflowStatus,
} from "./notesWorkflowMachine";
export type {
  NotesWorkflowStatus,
  NotesWorkflowContext,
  NotesWorkflowEvent,
  NotesWorkflowInput,
  NotesWorkflowActorRef,
  NotesWorkflowSnapshot,
} from "./notesWorkflowMachine";

export {
  hasCurrentNoteInStore,
  hasUnsavedChangesInStore,
  loadNoteIntoStore,
  persistCurrentDraftInStore,
} from "./useNotesStore";
