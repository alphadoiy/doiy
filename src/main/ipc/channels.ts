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

  // Artifacts
  artifactList: 'artifact:list',
  artifactRead: 'artifact:read',
  artifactDelete: 'artifact:delete',

  // Knowledge - Folders
  knowledgeListFolders: 'knowledge:list-folders',
  knowledgeCreateFolder: 'knowledge:create-folder',
  knowledgeRenameFolder: 'knowledge:rename-folder',
  knowledgeDeleteFolder: 'knowledge:delete-folder',
  knowledgeMoveFolder: 'knowledge:move-folder',

  // Knowledge - Wiki files
  knowledgeListWikiFiles: 'knowledge:list-wiki-files',
  knowledgeReadWikiFile: 'knowledge:read-wiki-file',
  knowledgeSaveWikiFile: 'knowledge:save-wiki-file',

  // Knowledge - Documents
  knowledgeListDocuments: 'knowledge:list-documents',
  knowledgeListDocumentsForNote: 'knowledge:list-documents-for-note',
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
  knowledgeGetDocumentIndexStatus: 'knowledge:get-document-index-status',
  knowledgeGetDocumentWikiStatus: 'knowledge:get-document-wiki-status',
  knowledgeDocumentPipelineChanged: 'knowledge:document-pipeline-changed',
  knowledgeRetryWikiCompile: 'knowledge:retry-wiki-compile',
  knowledgeRetryDocumentIngest: 'knowledge:retry-document-ingest',

  // Thumbnails
  getThumbnailPath: 'thumbnail:get-path',
  regenerateThumbnail: 'thumbnail:regenerate',

  // Notes
  notesList: 'notes:list',
  notesGet: 'notes:get',
  notesCreate: 'notes:create',
  notesUpdate: 'notes:update',
  notesDelete: 'notes:delete',
  notesCreateFromDocument: 'notes:create-from-document',
  notesGetForDocument: 'notes:get-for-document',

  // Annotations
  annotationsListForNote: 'annotations:list-for-note',
  annotationsCreateFromSelection: 'annotations:create-from-selection',
  annotationsAddComment: 'annotations:add-comment',
  annotationsUpdateStatus: 'annotations:update-status',
  annotationsDeleteComment: 'annotations:delete-comment',
  annotationsReanchorNote: 'annotations:reanchor-note',
  annotationsStatusChanged: 'annotations:status-changed',
  annotationsCommentAppended: 'annotations:comment-appended',
  annotationsAnchorRelocated: 'annotations:anchor-relocated',

  // Settings
  settingsGetProvider: 'settings:get-provider',
  settingsSaveProvider: 'settings:save-provider',
  settingsGetChatModel: 'settings:get-chat-model',
  settingsSaveChatModel: 'settings:save-chat-model',
  settingsGetEmbedding: 'settings:get-embedding',
  settingsSaveEmbedding: 'settings:save-embedding',
  settingsChanged: 'settings:changed',

  // Logging / diagnostics
  loggingRendererRecord: 'logging:renderer-record',
  loggingDiagnosticsCreate: 'logging:diagnostics-create',

  // Skills
  skillsList: 'skills:list',
  skillsGet: 'skills:get',
  skillsCreate: 'skills:create',
  skillsUpdate: 'skills:update',
  skillsToggle: 'skills:toggle',
  skillsDelete: 'skills:delete',
  skillsImportZip: 'skills:import-zip',
  skillsImportGithub: 'skills:import-github',
  skillsChanged: 'skills:changed',

  // Chat
  chatListSessions: 'chat:list-sessions',
  chatCreateSession: 'chat:create-session',
  chatRenameSession: 'chat:rename-session',
  chatDeleteSession: 'chat:delete-session',
  chatListMessages: 'chat:list-messages',
  chatStartStream: 'chat:start-stream',
  chatCancelStream: 'chat:cancel-stream',
  chatApproveToolCall: 'chat:approve-tool-call',
  chatRejectToolCall: 'chat:reject-tool-call',
  chatStreamEvent: 'chat:stream-event',

  // Agent
  agentStartJob: 'agent:start-job',
  agentGetJob: 'agent:get-job',
  agentListJobs: 'agent:list-jobs',
  agentCancelJob: 'agent:cancel-job',
  agentQuery: 'agent:query',
  agentQueryStream: 'agent:query-stream',
  agentCancelQueryStream: 'agent:cancel-query-stream',
  agentQueryStreamEvent: 'agent:query-stream-event',
  agentRebuildIndex: 'agent:rebuild-index',
  agentRunLint: 'agent:run-lint',
  agentGetRuntimeStatus: 'agent:get-runtime-status',
  agentRuntimeStatusChanged: 'agent:runtime-status-changed',
  agentTaskStatusChanged: 'agent:task-status-changed',
  agentTaskLogAppended: 'agent:task-log-appended',
  agentScheduledTaskFired: 'agent:scheduled-task-fired',

  // Runtime
  runtimeGetStatus: 'runtime:get-status',
  runtimeDetect: 'runtime:detect',
  runtimeHealthCheck: 'runtime:health-check',
  runtimeProvision: 'runtime:provision',
  runtimeStatusChanged: 'runtime:status-changed',
  runtimeProvisionProgressGet: 'runtime:provision-progress-get',
  runtimeProvisionProgressChanged: 'runtime:provision-progress-changed',
  sandboxContainerGet: 'sandbox-container:get',
  sandboxContainerPreviewInstall: 'sandbox-container:preview-install',
  sandboxContainerMutate: 'sandbox-container:mutate',
  sandboxContainerClear: 'sandbox-container:clear',
  sandboxContainerReset: 'sandbox-container:reset',
  sandboxContainerChanged: 'sandbox-container:changed',

  // AI Edit
  aiEditStart: 'ai-edit:start',
  aiEditCancel: 'ai-edit:cancel',
  aiEditClarifyResponse: 'ai-edit:clarify-response',
  aiEditPlanReviewResponse: 'ai-edit:plan-review-response',
  aiEditStreamEvent: 'ai-edit:stream-event',
} as const
