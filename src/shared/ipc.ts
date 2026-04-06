export type SupportedFileType = 'pdf' | 'md' | 'note' | 'web'

export type IpcError = {
  code: string
  message: string
  details?: unknown
}

export type IpcSuccess<T> = {
  ok: true
  data: T
  error: null
}

export type IpcFailure = {
  ok: false
  data: null
  error: IpcError
}

export type IpcResponse<T> = IpcSuccess<T> | IpcFailure

export type WindowControlAction = 'minimize' | 'maximize_or_restore' | 'close'
export type TabContextMenuAction = 'reload' | 'close' | 'close-others' | 'close-right' | null

export type WindowState = {
  isPinned: boolean
  isMaximized: boolean
  isFullscreen: boolean
  isMac: boolean
}

export type WindowPinState = { isPinned: boolean }
export type WindowControlResult = { action: WindowControlAction }

export type SidebarItemId = 'knowledge' | 'notes' | 'settings'

export type Tab = {
  id: string
  title: string
  active?: boolean
  sidebarId?: SidebarItemId
  viewerDocId?: string
  viewerUrl?: string
}

export type TabCreateInput = {
  title?: string
  sidebarId?: SidebarItemId
  viewerDocId?: string
  viewerUrl?: string
}

export type TabCreateResult = { tab: Tab }
export type TabResult = { tabId: string }

export type Folder = {
  id: string
  name: string
  parentId: string | null
  createdAt: number
  updatedAt: number
  itemCount?: number
}

export type FolderWithChildren = Folder & {
  children: FolderWithChildren[]
}

export type Document = {
  id: string
  originalName: string
  fileType: SupportedFileType
  fileSize: number
  storagePath: string
  folderId: string
  createdAt: number
  updatedAt: number
  thumbnailPath?: string | null
  thumbnailStatus?: 'pending' | 'generating' | 'ready' | 'failed'
}

export type FolderListResult = { tree: FolderWithChildren[]; flat: Folder[] }
export type FolderResult = { folder: Folder }
export type FolderDeleteResult = { success: boolean; folderId: string }

export type DocumentListResult = { documents: Document[] }
export type DocumentResult = { document: Document }
export type DocumentsResult = { documents: Document[] }
export type DocumentDeleteResult = { success: boolean; documentId: string }
export type DocumentContentResult = { content: ArrayBuffer | string; mimeType: string; document: Document }
export type TwitterImportPrepareResult = { supported: boolean; reason?: string }
export type OpenWebDocumentResult = { documentId: string; url: string }

export type ThumbnailPathResult = { path: string; dataUrl?: string }
export type ThumbnailStatusChangedPayload = {
  documentId: string
  folderId: string
  status: 'ready' | 'failed'
}

export type Note = {
  id: string
  title: string
  content: string
  source_document_id: string | null
  created_at: number
  updated_at: number
}

export type CreateNoteInput = {
  title: string
  content?: string
  source_document_id?: string
}

export type UpdateNoteInput = {
  title?: string
  content?: string
}

export type NoteResult = { note: Note }
export type NotesResult = { notes: Note[] }
export type NoteDeleteResult = { success: boolean; noteId: string }

export interface WorkbenchApi {
  getWindowState: () => Promise<IpcResponse<WindowState>>
  togglePin: (next?: boolean) => Promise<IpcResponse<WindowPinState>>
  controlWindow: (action: WindowControlAction) => Promise<IpcResponse<WindowControlResult>>

  newTab: (input?: TabCreateInput) => Promise<IpcResponse<TabCreateResult>>
  activateTab: (tabId: string) => Promise<IpcResponse<TabResult>>
  closeTab: (tabId: string) => Promise<IpcResponse<TabResult>>
  showTabContextMenu: (tabId: string, isHome: boolean) => Promise<IpcResponse<{ action: TabContextMenuAction }>>

  listFolders: () => Promise<IpcResponse<FolderListResult>>
  createFolder: (name: string, parentId?: string | null) => Promise<IpcResponse<FolderResult>>
  renameFolder: (folderId: string, newName: string) => Promise<IpcResponse<FolderResult>>
  deleteFolder: (folderId: string) => Promise<IpcResponse<FolderDeleteResult>>
  moveFolder: (folderId: string, newParentId: string | null) => Promise<IpcResponse<FolderResult>>

  listDocuments: (folderId: string) => Promise<IpcResponse<DocumentListResult>>
  uploadDocuments: (folderId: string) => Promise<IpcResponse<DocumentsResult>>
  uploadFromPaths: (filePaths: string[], folderId: string) => Promise<IpcResponse<DocumentsResult>>
  deleteDocument: (documentId: string) => Promise<IpcResponse<DocumentDeleteResult>>
  moveDocument: (documentId: string, newFolderId: string) => Promise<IpcResponse<DocumentResult>>
  renameDocument: (documentId: string, newName: string) => Promise<IpcResponse<DocumentResult>>
  readDocumentContent: (documentId: string) => Promise<IpcResponse<DocumentContentResult>>
  createDocumentFromText: (
    folderId: string,
    originalName: string,
    content: string
  ) => Promise<IpcResponse<DocumentResult>>
  createDocumentFromNote: (noteId: string, folderId: string) => Promise<IpcResponse<DocumentResult>>
  createDocumentFromWebLink: (folderId: string, url: string) => Promise<IpcResponse<DocumentResult>>
  prepareTwitterImport: (url: string) => Promise<IpcResponse<TwitterImportPrepareResult>>
  openWebDocument: (documentId: string) => Promise<IpcResponse<OpenWebDocumentResult>>

  getThumbnailPath: (documentId: string) => Promise<IpcResponse<ThumbnailPathResult>>
  onThumbnailStatusChanged: (listener: (payload: ThumbnailStatusChangedPayload) => void) => (() => void)

  listNotes: () => Promise<IpcResponse<NotesResult>>
  getNote: (id: string) => Promise<IpcResponse<NoteResult>>
  createNote: (input: CreateNoteInput) => Promise<IpcResponse<NoteResult>>
  updateNote: (id: string, input: UpdateNoteInput) => Promise<IpcResponse<NoteResult>>
  deleteNote: (id: string) => Promise<IpcResponse<NoteDeleteResult>>
  createNoteFromDocument: (documentId: string, title: string) => Promise<IpcResponse<NoteResult>>
  getNotesForDocument: (documentId: string) => Promise<IpcResponse<NotesResult>>
}
