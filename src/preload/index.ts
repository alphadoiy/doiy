import { contextBridge, ipcRenderer } from 'electron'
import { IPC_CHANNELS } from '../main/ipc/channels'
import type { IpcResponse } from '../main/ipc/response'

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

// Notes types
type Note = {
  id: string
  title: string
  content: string
  source_document_id: string | null
  created_at: number
  updated_at: number
}

type CreateNoteInput = {
  title: string
  content?: string
  source_document_id?: string
}
type UpdateNoteInput = {
  title?: string
  content?: string
}

const api = {
  // Window API
  getWindowState: (): Promise<IpcResponse<WindowState>> => ipcRenderer.invoke(IPC_CHANNELS.windowGetState),
  togglePin: (next?: boolean): Promise<IpcResponse<WindowPinState>> =>
    ipcRenderer.invoke(IPC_CHANNELS.windowPinToggle, { next }),
  controlWindow: (action: WindowControlAction): Promise<IpcResponse<WindowControlResult>> =>
    ipcRenderer.invoke(IPC_CHANNELS.windowControl, { action }),

  // Tabs API
  newTab: (): Promise<IpcResponse<TabResult>> => ipcRenderer.invoke(IPC_CHANNELS.tabsNew),
  activateTab: (tabId: string): Promise<IpcResponse<TabResult>> =>
    ipcRenderer.invoke(IPC_CHANNELS.tabsActivate, { tabId }),
  closeTab: (tabId: string): Promise<IpcResponse<TabResult>> =>
    ipcRenderer.invoke(IPC_CHANNELS.tabsClose, { tabId }),
  showTabContextMenu: (tabId: string, isHome: boolean): Promise<IpcResponse<{ action: string | null }>> =>
    ipcRenderer.invoke(IPC_CHANNELS.tabsContextMenu, { tabId, isHome }),

  // Knowledge - Folders API
  listFolders: (): Promise<IpcResponse<FolderListResult>> =>
    ipcRenderer.invoke(IPC_CHANNELS.knowledgeListFolders),
  createFolder: (name: string, parentId?: string | null): Promise<IpcResponse<FolderResult>> =>
    ipcRenderer.invoke(IPC_CHANNELS.knowledgeCreateFolder, { name, parentId }),
  renameFolder: (folderId: string, newName: string): Promise<IpcResponse<FolderResult>> =>
    ipcRenderer.invoke(IPC_CHANNELS.knowledgeRenameFolder, { folderId, newName }),
  deleteFolder: (folderId: string): Promise<IpcResponse<FolderDeleteResult>> =>
    ipcRenderer.invoke(IPC_CHANNELS.knowledgeDeleteFolder, { folderId }),
  moveFolder: (folderId: string, newParentId: string | null): Promise<IpcResponse<FolderResult>> =>
    ipcRenderer.invoke(IPC_CHANNELS.knowledgeMoveFolder, { folderId, newParentId }),

  // Knowledge - Documents API
  listDocuments: (folderId: string): Promise<IpcResponse<DocumentListResult>> =>
    ipcRenderer.invoke(IPC_CHANNELS.knowledgeListDocuments, { folderId }),
  uploadDocuments: (folderId: string): Promise<IpcResponse<DocumentsResult>> =>
    ipcRenderer.invoke(IPC_CHANNELS.knowledgeUploadDocuments, { folderId }),
  uploadFromPaths: (filePaths: string[], folderId: string): Promise<IpcResponse<DocumentsResult>> =>
    ipcRenderer.invoke(IPC_CHANNELS.knowledgeUploadFromPaths, { filePaths, folderId }),
  deleteDocument: (documentId: string): Promise<IpcResponse<DocumentDeleteResult>> =>
    ipcRenderer.invoke(IPC_CHANNELS.knowledgeDeleteDocument, { documentId }),
  moveDocument: (documentId: string, newFolderId: string): Promise<IpcResponse<DocumentResult>> =>
    ipcRenderer.invoke(IPC_CHANNELS.knowledgeMoveDocument, { documentId, newFolderId }),
  renameDocument: (documentId: string, newName: string): Promise<IpcResponse<DocumentResult>> =>
    ipcRenderer.invoke(IPC_CHANNELS.knowledgeRenameDocument, { documentId, newName }),
  readDocumentContent: (documentId: string): Promise<IpcResponse<DocumentContentResult>> =>
    ipcRenderer.invoke(IPC_CHANNELS.knowledgeReadDocumentContent, { documentId }),
  createDocumentFromText: (
    folderId: string,
    originalName: string,
    content: string
  ): Promise<IpcResponse<DocumentResult>> =>
    ipcRenderer.invoke(IPC_CHANNELS.knowledgeCreateDocumentFromText, { folderId, originalName, content }),

  // Thumbnails API
  getThumbnailPath: (documentId: string): Promise<IpcResponse<{ path: string; dataUrl?: string }>> =>
    ipcRenderer.invoke(IPC_CHANNELS.getThumbnailPath, { documentId }),
  onThumbnailStatusChanged: (
    listener: (payload: ThumbnailStatusChangedPayload) => void
  ): (() => void) => {
    const handler = (_event: Electron.IpcRendererEvent, payload: ThumbnailStatusChangedPayload) => {
      listener(payload)
    }
    ipcRenderer.on(IPC_CHANNELS.thumbnailStatusChanged, handler)
    return () => {
      ipcRenderer.removeListener(IPC_CHANNELS.thumbnailStatusChanged, handler)
    }
  },

  // Notes API
  listNotes: (): Promise<IpcResponse<{ notes: Note[] }>> =>
    ipcRenderer.invoke(IPC_CHANNELS.notesList),
  getNote: (id: string): Promise<IpcResponse<{ note: Note }>> =>
    ipcRenderer.invoke(IPC_CHANNELS.notesGet, id),
  createNote: (input: CreateNoteInput): Promise<IpcResponse<{ note: Note }>> =>
    ipcRenderer.invoke(IPC_CHANNELS.notesCreate, input),
  updateNote: (id: string, input: UpdateNoteInput): Promise<IpcResponse<{ note: Note }>> =>
    ipcRenderer.invoke(IPC_CHANNELS.notesUpdate, id, input),
  deleteNote: (id: string): Promise<IpcResponse<{ success: boolean; noteId: string }>> =>
    ipcRenderer.invoke(IPC_CHANNELS.notesDelete, id),
  createNoteFromDocument: (documentId: string, title: string): Promise<IpcResponse<{ note: Note }>> =>
    ipcRenderer.invoke(IPC_CHANNELS.notesCreateFromDocument, documentId, title),
  getNotesForDocument: (documentId: string): Promise<IpcResponse<{ notes: Note[] }>> =>
    ipcRenderer.invoke(IPC_CHANNELS.notesGetForDocument, documentId)
}

contextBridge.exposeInMainWorld('workbench', api)
