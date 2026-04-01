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
