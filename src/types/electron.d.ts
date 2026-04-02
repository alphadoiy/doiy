type IpcError = {
  code: string
  message: string
  details?: unknown
}

type IpcSuccess<T> = {
  ok: true
  data: T
  error: null
}

type IpcFailure = {
  ok: false
  data: null
  error: IpcError
}

type IpcResponse<T> = IpcSuccess<T> | IpcFailure

type WindowState = {
  isPinned: boolean
  isMaximized: boolean
  isFullscreen: boolean
  isMac: boolean
}

type WindowControlAction = 'minimize' | 'maximize_or_restore' | 'close'

type WindowPinState = { isPinned: boolean }
type WindowControlResult = { action: WindowControlAction }
type TabResult = { tabId: string }

// Knowledge types
type Folder = {
  id: string
  name: string
  parentId: string | null
  createdAt: number
  updatedAt: number
  itemCount?: number // 文件夹统计信息（可选，仅在列表时提供）
}

type FolderWithChildren = Folder & {
  children: FolderWithChildren[]
}

type Document = {
  id: string
  originalName: string
  fileType: 'pdf' | 'md'
  fileSize: number
  storagePath: string
  folderId: string
  createdAt: number
  updatedAt: number
  thumbnailPath?: string | null
  thumbnailStatus?: 'pending' | 'generating' | 'ready' | 'failed'
}

type FolderListResult = { tree: FolderWithChildren[]; flat: Folder[] }
type FolderResult = { folder: Folder }
type FolderDeleteResult = { success: boolean; folderId: string }
type DocumentListResult = { documents: Document[] }
type DocumentResult = { document: Document }
type DocumentsResult = { documents: Document[] }
type DocumentDeleteResult = { success: boolean; documentId: string }
type DocumentContentResult = { content: ArrayBuffer | string; mimeType: string; document: Document }
type ThumbnailStatusChangedPayload = {
  documentId: string
  folderId: string
  status: 'ready' | 'failed'
}

interface WorkbenchApi {
  // Window
  getWindowState: () => Promise<IpcResponse<WindowState>>
  togglePin: (next?: boolean) => Promise<IpcResponse<WindowPinState>>
  controlWindow: (action: WindowControlAction) => Promise<IpcResponse<WindowControlResult>>

  // Tabs
  newTab: () => Promise<IpcResponse<TabResult>>
  activateTab: (tabId: string) => Promise<IpcResponse<TabResult>>
  closeTab: (tabId: string) => Promise<IpcResponse<TabResult>>
  showTabContextMenu: (tabId: string, isHome: boolean) => Promise<IpcResponse<{ action: string | null }>>

  // Knowledge - Folders
  listFolders: () => Promise<IpcResponse<FolderListResult>>
  createFolder: (name: string, parentId?: string | null) => Promise<IpcResponse<FolderResult>>
  renameFolder: (folderId: string, newName: string) => Promise<IpcResponse<FolderResult>>
  deleteFolder: (folderId: string) => Promise<IpcResponse<FolderDeleteResult>>
  moveFolder: (folderId: string, newParentId: string | null) => Promise<IpcResponse<FolderResult>>

  // Knowledge - Documents
  listDocuments: (folderId: string) => Promise<IpcResponse<DocumentListResult>>
  uploadDocuments: (folderId: string) => Promise<IpcResponse<DocumentsResult>>
  uploadFromPaths: (filePaths: string[], folderId: string) => Promise<IpcResponse<DocumentsResult>>
  deleteDocument: (documentId: string) => Promise<IpcResponse<DocumentDeleteResult>>
  moveDocument: (documentId: string, newFolderId: string) => Promise<IpcResponse<DocumentResult>>
  renameDocument: (documentId: string, newName: string) => Promise<IpcResponse<DocumentResult>>
  readDocumentContent: (documentId: string) => Promise<IpcResponse<DocumentContentResult>>

  // Thumbnails
  getThumbnailPath: (documentId: string) => Promise<IpcResponse<{ path: string; dataUrl?: string }>>
  onThumbnailStatusChanged: (
    listener: (payload: ThumbnailStatusChangedPayload) => void
  ) => (() => void)
}

declare global {
  interface Window {
    workbench?: WorkbenchApi
  }
}

export {}
