export {
  useWindowStore,
  selectIsPinned,
  selectIsMac,
  selectIsElectronEnv,
  selectIsDark,
} from "./useWindowStore";
export type { WindowControlAction } from "@/shared/ipc";

export {
  useTabStore,
  selectActiveTab,
  selectActiveTabId,
  selectActiveSidebarItem,
  selectActiveViewerDocId,
  selectActiveViewerUrl,
  selectTabs,
} from "./useTabStore";
export type { Tab, SidebarItemId } from "./useTabStore";

export {
  useKnowledgeDataStore,
} from "./useKnowledgeDataStore";
export {
  useKnowledgeNavigationStore,
} from "./useKnowledgeNavigationStore";
export {
  useKnowledgeUIStore,
} from "./useKnowledgeUIStore";
export {
  useKnowledgeActionsStore,
} from "./useKnowledgeActionsStore";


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
  selectHasUnsavedChanges,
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
  findChildrenFolders,
  buildBreadcrumb,
} from "./useKnowledgeStore";
export type {
  ViewMode,
} from "./useKnowledgeUIStore";
export type {
  Folder,
  FolderWithChildren,
  Document,
} from "./useKnowledgeDataStore";

export {
  hasCurrentNoteInStore,
  hasUnsavedChangesInStore,
  loadNoteIntoStore,
  persistCurrentDraftInStore,
} from "./useNotesStore";
