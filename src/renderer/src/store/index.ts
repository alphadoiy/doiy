export {
  useWindowStore,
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
  useKnowledgeStore,
} from "./useKnowledgeStore";
export {
  useKnowledgeActionsStore,
} from "./useKnowledgeActionsStore";
export {
  useKnowledgeQueryStore,
  selectKnowledgeQueryMessages,
  selectKnowledgeQueryPanelExpanded,
  selectKnowledgeQueryError,
} from "./useKnowledgeQueryStore";

export {
  useAgentStore,
  selectPrimaryActiveAgentRuntime,
  selectPrimaryActiveAgentRuntimeIndicator,
} from "./useAgentStore";
export type { AgentRuntimeIndicatorState } from "./useAgentStore";

export {
  useDocumentViewerStore,
  selectDocument,
  selectContent,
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
} from "./useKnowledgeStore";
export type {
  Folder,
  FolderWithChildren,
  Document,
  DocumentIndexStatus,
  DocumentPipelineSnapshot,
  DocumentPipelineThumbnailStatus,
  DocumentWikiStatus,
  WikiFileEntry,
} from "./useKnowledgeStore";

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
} from './useAnnotationsStore'

export {
  useAiEditStore,
  selectAiEditStatus,
  selectAiEditAgentSteps,
  selectAiEditPlan,
  selectAiEditSuggestions,
  selectAiEditPendingClarify,
  selectAiEditPendingPlanReview,
  selectAiEditPlanSteps,
} from './useAiEditStore'
export type { AiSuggestion } from './useAiEditStore'
