import { contextBridge, ipcRenderer } from 'electron'
import { IPC_CHANNELS } from '../main/ipc/channels'
import type {
  CreateNoteInput,
  IpcResponse,
  TabContextMenuAction,
  ThumbnailPathResult,
  ThumbnailStatusChangedPayload,
  UpdateNoteInput,
  WindowControlAction,
  WindowControlResult,
  WindowPinState,
  WindowState,
  FolderListResult,
  FolderResult,
  FolderDeleteResult,
  DocumentListResult,
  DocumentResult,
  DocumentsResult,
  DocumentDeleteResult,
  DocumentContentResult,
  TwitterImportPrepareResult,
  OpenWebDocumentResult,
  NoteResult,
  NoteDeleteResult,
  NotesResult,
  TabCreateInput,
  TabCreateResult,
  TabResult,
  WorkbenchApi
} from '@/shared/ipc'

const api: WorkbenchApi = {
  // Window API
  getWindowState: (): Promise<IpcResponse<WindowState>> => ipcRenderer.invoke(IPC_CHANNELS.windowGetState),
  togglePin: (next?: boolean): Promise<IpcResponse<WindowPinState>> =>
    ipcRenderer.invoke(IPC_CHANNELS.windowPinToggle, { next }),
  controlWindow: (action: WindowControlAction): Promise<IpcResponse<WindowControlResult>> =>
    ipcRenderer.invoke(IPC_CHANNELS.windowControl, { action }),

  // Tabs API
  newTab: (input?: TabCreateInput): Promise<IpcResponse<TabCreateResult>> =>
    ipcRenderer.invoke(IPC_CHANNELS.tabsNew, input),
  activateTab: (tabId: string): Promise<IpcResponse<TabResult>> =>
    ipcRenderer.invoke(IPC_CHANNELS.tabsActivate, { tabId }),
  closeTab: (tabId: string): Promise<IpcResponse<TabResult>> =>
    ipcRenderer.invoke(IPC_CHANNELS.tabsClose, { tabId }),
  showTabContextMenu: (tabId: string, isHome: boolean): Promise<IpcResponse<{ action: TabContextMenuAction }>> =>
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
  createDocumentFromNote: (noteId: string, folderId: string): Promise<IpcResponse<DocumentResult>> =>
    ipcRenderer.invoke(IPC_CHANNELS.knowledgeCreateDocumentFromNote, { noteId, folderId }),
  createDocumentFromWebLink: (folderId: string, url: string): Promise<IpcResponse<DocumentResult>> =>
    ipcRenderer.invoke(IPC_CHANNELS.knowledgeCreateDocumentFromWebLink, { folderId, url }),
  prepareTwitterImport: (url: string): Promise<IpcResponse<TwitterImportPrepareResult>> =>
    ipcRenderer.invoke(IPC_CHANNELS.knowledgePrepareTwitterImport, { url }),
  openWebDocument: (documentId: string): Promise<IpcResponse<OpenWebDocumentResult>> =>
    ipcRenderer.invoke(IPC_CHANNELS.knowledgeOpenWebDocument, { documentId }),

  // Thumbnails API
  getThumbnailPath: (documentId: string): Promise<IpcResponse<ThumbnailPathResult>> =>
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
  listNotes: (): Promise<IpcResponse<NotesResult>> =>
    ipcRenderer.invoke(IPC_CHANNELS.notesList),
  getNote: (id: string): Promise<IpcResponse<NoteResult>> =>
    ipcRenderer.invoke(IPC_CHANNELS.notesGet, id),
  createNote: (input: CreateNoteInput): Promise<IpcResponse<NoteResult>> =>
    ipcRenderer.invoke(IPC_CHANNELS.notesCreate, input),
  updateNote: (id: string, input: UpdateNoteInput): Promise<IpcResponse<NoteResult>> =>
    ipcRenderer.invoke(IPC_CHANNELS.notesUpdate, id, input),
  deleteNote: (id: string): Promise<IpcResponse<NoteDeleteResult>> =>
    ipcRenderer.invoke(IPC_CHANNELS.notesDelete, id),
  createNoteFromDocument: (documentId: string, title: string): Promise<IpcResponse<NoteResult>> =>
    ipcRenderer.invoke(IPC_CHANNELS.notesCreateFromDocument, documentId, title),
  getNotesForDocument: (documentId: string): Promise<IpcResponse<NotesResult>> =>
    ipcRenderer.invoke(IPC_CHANNELS.notesGetForDocument, documentId)
}

contextBridge.exposeInMainWorld('workbench', api)
