export const IPC_CHANNELS = {
  // Window
  windowGetState: 'window:get-state',
  windowPinToggle: 'window:pin-toggle',
  windowControl: 'window:control',

  // Tabs
  tabsNew: 'tabs:new',
  tabsActivate: 'tabs:activate',
  tabsClose: 'tabs:close',
  tabsContextMenu: 'tabs:context-menu',

  // Knowledge - Folders
  knowledgeListFolders: 'knowledge:list-folders',
  knowledgeCreateFolder: 'knowledge:create-folder',
  knowledgeRenameFolder: 'knowledge:rename-folder',
  knowledgeDeleteFolder: 'knowledge:delete-folder',
  knowledgeMoveFolder: 'knowledge:move-folder',

  // Knowledge - Documents
  knowledgeListDocuments: 'knowledge:list-documents',
  knowledgeUploadDocuments: 'knowledge:upload-documents',
  knowledgeUploadFromPaths: 'knowledge:upload-from-paths',
  knowledgeDeleteDocument: 'knowledge:delete-document',
  knowledgeMoveDocument: 'knowledge:move-document',
  knowledgeRenameDocument: 'knowledge:rename-document',
  knowledgeReadDocumentContent: 'knowledge:read-document-content',
  knowledgeCreateDocumentFromText: 'knowledge:create-document-from-text',
  knowledgeCreateDocumentFromNote: 'knowledge:create-document-from-note',
  knowledgeCreateDocumentFromWebLink: 'knowledge:create-document-from-web-link',
  knowledgePrepareTwitterImport: 'knowledge:prepare-twitter-import',
  knowledgeOpenWebDocument: 'knowledge:open-web-document',

  // Thumbnails
  getThumbnailPath: 'thumbnail:get-path',
  thumbnailStatusChanged: 'thumbnail:status-changed',

  // Notes
  notesList: 'notes:list',
  notesGet: 'notes:get',
  notesCreate: 'notes:create',
  notesUpdate: 'notes:update',
  notesDelete: 'notes:delete',
  notesCreateFromDocument: 'notes:create-from-document',
  notesGetForDocument: 'notes:get-for-document'
} as const

