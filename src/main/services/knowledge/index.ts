export {
  getAllFolders,
  getAllFoldersWithStats,
  getFoldersByParent,
  getFolderById,
  getFolderTree,
  buildFolderTree,
  createFolder,
  renameFolder,
  deleteFolder,
  moveFolder,
  ensureDefaultFolders,
  type Folder,
  type FolderWithStats,
  type FolderWithChildren
} from './FolderService'

export {
  getDocumentsByFolder,
  getDocumentById,
  getAllDocuments,
  getDocumentsByNoteId,
  getDocumentFilePath,
  readDocumentContent,
  uploadDocument,
  uploadDocuments,
  deleteDocument,
  moveDocument,
  renameDocument,
  createDocumentFromText,
  createDocumentFromNote,
  createDocumentFromWebLink,
  prepareTwitterImport,
  openWebDocument,
  openFileDialogAndUpload,
  type Document
} from './DocumentService'
export { notifyDocumentPipelineChanged } from './DocumentPipelineService'
