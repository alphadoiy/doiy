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
  selectActiveMarkdownDoc,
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
  useKnowledgeQueryStore,
  selectKnowledgeQueryMessages,
  selectKnowledgeQueryPanelExpanded,
  selectKnowledgeQueryIsStreaming,
  selectKnowledgeQueryError,
} from "./useKnowledgeQueryStore";

export {
  useAgentStore,
} from "./useAgentStore";

export {
  useDocumentViewerStore,
  selectCurrentDocId,
  selectDocument,
  selectContent,
  selectMimeType,
  selectIsLoading as selectViewerIsLoading,
  selectError as selectViewerError,
  selectSelection,
  selectCitationFocus,
  selectFileType,
} from "./useDocumentViewerStore";
export type {
  FileType,
  ViewerDocument,
  SelectionInfo,
  CitationFocusTarget,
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
} from "./useKnowledgeDataStore";
export type {
  ViewMode,
} from "./useKnowledgeUIStore";
export type {
  Folder,
  FolderWithChildren,
  Document,
  DocumentIndexStatus,
  DocumentWikiStatus,
  WikiFileEntry,
} from "./useKnowledgeDataStore";

export {
  hasCurrentNoteInStore,
  hasUnsavedChangesInStore,
  loadNoteIntoStore,
  persistCurrentDraftInStore,
} from "./useNotesStore";

export {
  useSettingsStore,
  selectSettingsBaseUrl,
  selectSettingsEmbeddingBaseUrl,
  selectSettingsEmbeddingDimensions,
  selectSettingsEmbeddingHasToken,
  selectSettingsEmbeddingModel,
  selectSettingsEmbeddingTokenInput,
  selectSettingsTokenInput,
  selectSettingsHasToken,
  selectSettingsIsLoading,
  selectSettingsIsSaving,
  selectSettingsError,
  selectSettingsSavedAt,
  selectSettingsModel,
} from './useSettingsStore'

export {
  useAnnotationsStore,
  selectThreadsForCurrentNote,
  selectActiveAnnotation,
  selectAnnotationError,
} from './useAnnotationsStore'

export {
  useAiEditStore,
  selectAiEditStatus,
  selectAiEditAgentSteps,
  selectAiEditSuggestions,
  selectAiEditPendingClarify,
  selectAiEditPlanSteps,
} from './useAiEditStore'
export type { AiSuggestion } from './useAiEditStore'

export {
  useRuntimeStore,
  selectRuntimeList,
  selectRuntimeLoading,
  selectRuntimeProvisioning,
  selectRuntimeError,
  selectRuntimeProvisionError,
  selectRuntimeUpdatedAt,
} from './useRuntimeStore'
