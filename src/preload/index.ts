import { contextBridge, ipcRenderer } from 'electron'
import { IPC_CHANNELS } from '../main/ipc/channels'
import type {
  AddAnnotationCommentInput,
  AgentJobListResult,
  AgentJobResult,
  AgentQueryRequest,
  AgentQueryResponseResult,
  AgentRuntimeStatusChangedPayload,
  AgentRuntimeStatusListResult,
  AgentScheduledTaskFiredPayload,
  AgentStreamEvent,
  ArtifactDeleteInput,
  ArtifactDeleteResult,
  ArtifactListResult,
  ArtifactReadInput,
  ArtifactReadResult,
  AgentTaskLogAppendedPayload,
  AgentTaskStatusChangedPayload,
  AgentQueryStreamStartResult,
  AiEditClarifyResponse,
  AiEditPlanReviewResponse,
  AiEditRequest,
  AiEditStreamEvent,
  AnnotationAnchorRelocatedPayload,
  AnnotationCommentAppendedPayload,
  AnnotationCommentResult,
  AnnotationDeleteCommentResult,
  AnnotationReanchorResult,
  AnnotationStatusChangedPayload,
  AnnotationThreadListResult,
  AnnotationThreadResult,
  CancelAgentJobResult,
  CancelAgentQueryStreamResult,
  CancelAiEditResult,
  CancelChatStreamInput,
  CancelChatStreamResult,
  ChatModelSettingsResult,
  ChatStreamEvent,
  ChatToolApprovalDecisionInput,
  ChatToolApprovalDecisionResult,
  CreateAnnotationFromSelectionInput,
  CreateChatSessionInput,
  CreateChatSessionResult,
  CreateNoteInput,
  CreateSkillInput,
  DeleteAnnotationCommentInput,
  DeleteChatSessionInput,
  DeleteChatSessionResult,
  DiagnosticBundleInput,
  DiagnosticBundleResult,
  DocumentContentResult,
  DocumentDeleteResult,
  DocumentIndexStatusResult,
  DocumentListResult,
  DocumentPipelineChangedPayload,
  DocumentWikiStatusResult,
  DocumentResult,
  DocumentsResult,
  EmbeddingSettingsResult,
  FolderDeleteResult,
  FolderListResult,
  FolderResult,
  IpcResponse,
  ImportSkillZipInput,
  ImportSkillFromGithubInput,
  ListAgentJobsInput,
  ListChatMessagesInput,
  ListChatMessagesResult,
  ListChatSessionsResult,
  NoteDeleteResult,
  NoteResult,
  NotesResult,
  OpenWebDocumentResult,
  ProviderSettingsResult,
  SandboxContainerChangedPayload,
  SandboxContainerClearInput,
  SandboxContainerInstallPreviewResult,
  SandboxContainerMutationInput,
  SandboxContainerSnapshotResult,
  RenameChatSessionInput,
  RenameChatSessionResult,
  RendererLogInput,
  ReanchorNoteInput,
  RuntimeDetectSingleResult,
  RuntimeHealthSingleResult,
  RuntimeProvisionProgressChangedPayload,
  RuntimeProvisionProgressResult,
  RuntimeProvisionInput,
  RuntimeProvisionSingleResult,
  RuntimeStatusChangedPayload,
  RuntimeStatusListResult,
  SaveChatModelSettingsResult,
  SaveEmbeddingSettingsResult,
  SaveProviderSettingsResult,
  SettingsChangedPayload,
  StartAgentJobInput,
  StartAgentQueryStreamInput,
  StartAiEditResult,
  StartChatStreamInput,
  StartChatStreamResult,
  SkillImportResult,
  SkillsChangedPayload,
  SkillListResult,
  SkillResult,
  SkillSlugInput,
  TabContextMenuAction,
  TabCreateInput,
  TabCreateResult,
  TabResult,
  ThumbnailPathResult,
  ThumbnailRegenerateResult,
  TwitterImportPrepareResult,
  UpdateAnnotationStatusInput,
  UpdateChatModelSettingsInput,
  UpdateEmbeddingSettingsInput,
  UpdateNoteInput,
  UpdateProviderSettingsInput,
  UpdateSkillInput,
  ToggleSkillInput,
  WikiFileListResult,
  WikiFileReadResult,
  WikiFileSaveResult,
  WindowControlAction,
  WindowControlResult,
  WindowPinState,
  WindowState,
  WorkbenchApi,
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
  listArtifacts: (): Promise<IpcResponse<ArtifactListResult>> =>
    ipcRenderer.invoke(IPC_CHANNELS.artifactList),
  readArtifact: (input: ArtifactReadInput): Promise<IpcResponse<ArtifactReadResult>> =>
    ipcRenderer.invoke(IPC_CHANNELS.artifactRead, input),
  deleteArtifact: (input: ArtifactDeleteInput): Promise<IpcResponse<ArtifactDeleteResult>> =>
    ipcRenderer.invoke(IPC_CHANNELS.artifactDelete, input),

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

  // Knowledge - Wiki Files API
  listWikiFiles: (): Promise<IpcResponse<WikiFileListResult>> =>
    ipcRenderer.invoke(IPC_CHANNELS.knowledgeListWikiFiles),
  readWikiFile: (slug: string): Promise<IpcResponse<WikiFileReadResult>> =>
    ipcRenderer.invoke(IPC_CHANNELS.knowledgeReadWikiFile, { slug }),
  saveWikiFile: (slug: string, content: string): Promise<IpcResponse<WikiFileSaveResult>> =>
    ipcRenderer.invoke(IPC_CHANNELS.knowledgeSaveWikiFile, { slug, content }),

  // Knowledge - Documents API
  listDocuments: (folderId: string): Promise<IpcResponse<DocumentListResult>> =>
    ipcRenderer.invoke(IPC_CHANNELS.knowledgeListDocuments, { folderId }),
  listDocumentsForNote: (noteId: string): Promise<IpcResponse<DocumentListResult>> =>
    ipcRenderer.invoke(IPC_CHANNELS.knowledgeListDocumentsForNote, { noteId }),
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
  getDocumentIndexStatus: (documentId: string): Promise<IpcResponse<DocumentIndexStatusResult>> =>
    ipcRenderer.invoke(IPC_CHANNELS.knowledgeGetDocumentIndexStatus, { documentId }),
  getDocumentWikiStatus: (documentId: string): Promise<IpcResponse<DocumentWikiStatusResult>> =>
    ipcRenderer.invoke(IPC_CHANNELS.knowledgeGetDocumentWikiStatus, { documentId }),
  onDocumentPipelineChanged: (
    listener: (payload: DocumentPipelineChangedPayload) => void
  ): (() => void) => {
    const handler = (_event: Electron.IpcRendererEvent, payload: DocumentPipelineChangedPayload) => {
      listener(payload)
    }
    ipcRenderer.on(IPC_CHANNELS.knowledgeDocumentPipelineChanged, handler)
    return () => {
      ipcRenderer.removeListener(IPC_CHANNELS.knowledgeDocumentPipelineChanged, handler)
    }
  },
  retryWikiCompile: (documentId: string): Promise<IpcResponse<{ ok: true }>> =>
    ipcRenderer.invoke(IPC_CHANNELS.knowledgeRetryWikiCompile, { documentId }),
  retryDocumentIngest: (documentId: string): Promise<IpcResponse<{ ok: true }>> =>
    ipcRenderer.invoke(IPC_CHANNELS.knowledgeRetryDocumentIngest, { documentId }),

  // Thumbnails API
  getThumbnailPath: (documentId: string): Promise<IpcResponse<ThumbnailPathResult>> =>
    ipcRenderer.invoke(IPC_CHANNELS.getThumbnailPath, { documentId }),
  regenerateThumbnail: (documentId: string): Promise<IpcResponse<ThumbnailRegenerateResult>> =>
    ipcRenderer.invoke(IPC_CHANNELS.regenerateThumbnail, { documentId }),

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
    ipcRenderer.invoke(IPC_CHANNELS.notesGetForDocument, documentId),

  // Annotations API
  listAnnotationsForNote: (noteId: string): Promise<IpcResponse<AnnotationThreadListResult>> =>
    ipcRenderer.invoke(IPC_CHANNELS.annotationsListForNote, { noteId }),
  createAnnotationFromSelection: (
    input: CreateAnnotationFromSelectionInput
  ): Promise<IpcResponse<AnnotationThreadResult>> =>
    ipcRenderer.invoke(IPC_CHANNELS.annotationsCreateFromSelection, input),
  addAnnotationComment: (input: AddAnnotationCommentInput): Promise<IpcResponse<AnnotationCommentResult>> =>
    ipcRenderer.invoke(IPC_CHANNELS.annotationsAddComment, input),
  updateAnnotationStatus: (input: UpdateAnnotationStatusInput): Promise<IpcResponse<AnnotationThreadResult>> =>
    ipcRenderer.invoke(IPC_CHANNELS.annotationsUpdateStatus, input),
  deleteAnnotationComment: (input: DeleteAnnotationCommentInput): Promise<IpcResponse<AnnotationDeleteCommentResult>> =>
    ipcRenderer.invoke(IPC_CHANNELS.annotationsDeleteComment, input),
  reanchorAnnotationsForNote: (input: ReanchorNoteInput): Promise<IpcResponse<AnnotationReanchorResult>> =>
    ipcRenderer.invoke(IPC_CHANNELS.annotationsReanchorNote, input),
  onAnnotationStatusChanged: (listener: (payload: AnnotationStatusChangedPayload) => void): (() => void) => {
    const handler = (_event: Electron.IpcRendererEvent, payload: AnnotationStatusChangedPayload) => listener(payload)
    ipcRenderer.on(IPC_CHANNELS.annotationsStatusChanged, handler)
    return () => ipcRenderer.removeListener(IPC_CHANNELS.annotationsStatusChanged, handler)
  },
  onAnnotationCommentAppended: (listener: (payload: AnnotationCommentAppendedPayload) => void): (() => void) => {
    const handler = (_event: Electron.IpcRendererEvent, payload: AnnotationCommentAppendedPayload) => listener(payload)
    ipcRenderer.on(IPC_CHANNELS.annotationsCommentAppended, handler)
    return () => ipcRenderer.removeListener(IPC_CHANNELS.annotationsCommentAppended, handler)
  },
  onAnnotationAnchorRelocated: (listener: (payload: AnnotationAnchorRelocatedPayload) => void): (() => void) => {
    const handler = (_event: Electron.IpcRendererEvent, payload: AnnotationAnchorRelocatedPayload) => listener(payload)
    ipcRenderer.on(IPC_CHANNELS.annotationsAnchorRelocated, handler)
    return () => ipcRenderer.removeListener(IPC_CHANNELS.annotationsAnchorRelocated, handler)
  },

  // Settings API
  getProviderSettings: (): Promise<IpcResponse<ProviderSettingsResult>> =>
    ipcRenderer.invoke(IPC_CHANNELS.settingsGetProvider),
  saveProviderSettings: (input: UpdateProviderSettingsInput): Promise<IpcResponse<SaveProviderSettingsResult>> =>
    ipcRenderer.invoke(IPC_CHANNELS.settingsSaveProvider, input),
  getChatModelSettings: (): Promise<IpcResponse<ChatModelSettingsResult>> =>
    ipcRenderer.invoke(IPC_CHANNELS.settingsGetChatModel),
  saveChatModelSettings: (input: UpdateChatModelSettingsInput): Promise<IpcResponse<SaveChatModelSettingsResult>> =>
    ipcRenderer.invoke(IPC_CHANNELS.settingsSaveChatModel, input),
  getEmbeddingSettings: (): Promise<IpcResponse<EmbeddingSettingsResult>> =>
    ipcRenderer.invoke(IPC_CHANNELS.settingsGetEmbedding),
  saveEmbeddingSettings: (input: UpdateEmbeddingSettingsInput): Promise<IpcResponse<SaveEmbeddingSettingsResult>> =>
    ipcRenderer.invoke(IPC_CHANNELS.settingsSaveEmbedding, input),
  onSettingsChanged: (listener: (payload: SettingsChangedPayload) => void): (() => void) => {
    const handler = (_event: Electron.IpcRendererEvent, payload: SettingsChangedPayload) => listener(payload)
    ipcRenderer.on(IPC_CHANNELS.settingsChanged, handler)
    return () => ipcRenderer.removeListener(IPC_CHANNELS.settingsChanged, handler)
  },

  // Logging API
  recordRendererLog: (input: RendererLogInput): void => {
    ipcRenderer.send(IPC_CHANNELS.loggingRendererRecord, input)
  },
  createDiagnosticBundle: (input?: DiagnosticBundleInput): Promise<IpcResponse<DiagnosticBundleResult>> =>
    ipcRenderer.invoke(IPC_CHANNELS.loggingDiagnosticsCreate, input),

  // Skills API
  listSkills: (): Promise<IpcResponse<SkillListResult>> =>
    ipcRenderer.invoke(IPC_CHANNELS.skillsList),
  getSkill: (input: SkillSlugInput): Promise<IpcResponse<SkillResult>> =>
    ipcRenderer.invoke(IPC_CHANNELS.skillsGet, input),
  createSkill: (input: CreateSkillInput): Promise<IpcResponse<SkillResult>> =>
    ipcRenderer.invoke(IPC_CHANNELS.skillsCreate, input),
  updateSkill: (input: UpdateSkillInput): Promise<IpcResponse<SkillResult>> =>
    ipcRenderer.invoke(IPC_CHANNELS.skillsUpdate, input),
  toggleSkill: (input: ToggleSkillInput): Promise<IpcResponse<SkillResult>> =>
    ipcRenderer.invoke(IPC_CHANNELS.skillsToggle, input),
  deleteSkill: (input: SkillSlugInput): Promise<IpcResponse<{ success: boolean; slug: string }>> =>
    ipcRenderer.invoke(IPC_CHANNELS.skillsDelete, input),
  importSkillZip: (input?: ImportSkillZipInput): Promise<IpcResponse<SkillImportResult>> =>
    ipcRenderer.invoke(IPC_CHANNELS.skillsImportZip, input),
  importSkillFromGithub: (input: ImportSkillFromGithubInput): Promise<IpcResponse<SkillImportResult>> =>
    ipcRenderer.invoke(IPC_CHANNELS.skillsImportGithub, input),
  onSkillsChanged: (listener: (payload: SkillsChangedPayload) => void): (() => void) => {
    const handler = (_event: Electron.IpcRendererEvent, payload: SkillsChangedPayload) => {
      listener(payload)
    }
    ipcRenderer.on(IPC_CHANNELS.skillsChanged, handler)
    return () => ipcRenderer.removeListener(IPC_CHANNELS.skillsChanged, handler)
  },

  // Chat API
  listChatSessions: (): Promise<IpcResponse<ListChatSessionsResult>> =>
    ipcRenderer.invoke(IPC_CHANNELS.chatListSessions),
  createChatSession: (input?: CreateChatSessionInput): Promise<IpcResponse<CreateChatSessionResult>> =>
    ipcRenderer.invoke(IPC_CHANNELS.chatCreateSession, input),
  renameChatSession: (input: RenameChatSessionInput): Promise<IpcResponse<RenameChatSessionResult>> =>
    ipcRenderer.invoke(IPC_CHANNELS.chatRenameSession, input),
  deleteChatSession: (input: DeleteChatSessionInput): Promise<IpcResponse<DeleteChatSessionResult>> =>
    ipcRenderer.invoke(IPC_CHANNELS.chatDeleteSession, input),
  listChatMessages: (input: ListChatMessagesInput): Promise<IpcResponse<ListChatMessagesResult>> =>
    ipcRenderer.invoke(IPC_CHANNELS.chatListMessages, input),
  startChatStream: (input: StartChatStreamInput): Promise<IpcResponse<StartChatStreamResult>> =>
    ipcRenderer.invoke(IPC_CHANNELS.chatStartStream, input),
  cancelChatStream: (input: CancelChatStreamInput): Promise<IpcResponse<CancelChatStreamResult>> =>
    ipcRenderer.invoke(IPC_CHANNELS.chatCancelStream, input),
  approveChatToolCall: (input: ChatToolApprovalDecisionInput): Promise<IpcResponse<ChatToolApprovalDecisionResult>> =>
    ipcRenderer.invoke(IPC_CHANNELS.chatApproveToolCall, input),
  rejectChatToolCall: (input: ChatToolApprovalDecisionInput): Promise<IpcResponse<ChatToolApprovalDecisionResult>> =>
    ipcRenderer.invoke(IPC_CHANNELS.chatRejectToolCall, input),
  onChatStreamEvent: (listener: (payload: ChatStreamEvent) => void): (() => void) => {
    const handler = (_event: Electron.IpcRendererEvent, payload: ChatStreamEvent) => listener(payload)
    ipcRenderer.on(IPC_CHANNELS.chatStreamEvent, handler)
    return () => ipcRenderer.removeListener(IPC_CHANNELS.chatStreamEvent, handler)
  },

  // Agent API
  startAgentJob: (input: StartAgentJobInput): Promise<IpcResponse<AgentJobResult>> =>
    ipcRenderer.invoke(IPC_CHANNELS.agentStartJob, input),
  getAgentJob: (jobId: string): Promise<IpcResponse<AgentJobResult>> =>
    ipcRenderer.invoke(IPC_CHANNELS.agentGetJob, { jobId }),
  listAgentJobs: (input?: ListAgentJobsInput): Promise<IpcResponse<AgentJobListResult>> =>
    ipcRenderer.invoke(IPC_CHANNELS.agentListJobs, input),
  cancelAgentJob: (jobId: string): Promise<IpcResponse<CancelAgentJobResult>> =>
    ipcRenderer.invoke(IPC_CHANNELS.agentCancelJob, { jobId }),
  queryAgent: (input: AgentQueryRequest): Promise<IpcResponse<AgentQueryResponseResult>> =>
    ipcRenderer.invoke(IPC_CHANNELS.agentQuery, input),
  queryAgentStream: (input: StartAgentQueryStreamInput): Promise<IpcResponse<AgentQueryStreamStartResult>> =>
    ipcRenderer.invoke(IPC_CHANNELS.agentQueryStream, input),
  cancelAgentQueryStream: (streamId: string): Promise<IpcResponse<CancelAgentQueryStreamResult>> =>
    ipcRenderer.invoke(IPC_CHANNELS.agentCancelQueryStream, { streamId }),
  rebuildAgentIndex: (): Promise<IpcResponse<AgentJobResult>> =>
    ipcRenderer.invoke(IPC_CHANNELS.agentRebuildIndex),
  runAgentLint: (): Promise<IpcResponse<AgentJobResult>> =>
    ipcRenderer.invoke(IPC_CHANNELS.agentRunLint),
  getAgentRuntimeStatus: (): Promise<IpcResponse<AgentRuntimeStatusListResult>> =>
    ipcRenderer.invoke(IPC_CHANNELS.agentGetRuntimeStatus),
  onAgentRuntimeStatusChanged: (listener: (payload: AgentRuntimeStatusChangedPayload) => void): (() => void) => {
    const handler = (_event: Electron.IpcRendererEvent, payload: AgentRuntimeStatusChangedPayload) => listener(payload)
    ipcRenderer.on(IPC_CHANNELS.agentRuntimeStatusChanged, handler)
    return () => ipcRenderer.removeListener(IPC_CHANNELS.agentRuntimeStatusChanged, handler)
  },
  onAgentTaskStatusChanged: (listener: (payload: AgentTaskStatusChangedPayload) => void): (() => void) => {
    const handler = (_event: Electron.IpcRendererEvent, payload: AgentTaskStatusChangedPayload) => listener(payload)
    ipcRenderer.on(IPC_CHANNELS.agentTaskStatusChanged, handler)
    return () => ipcRenderer.removeListener(IPC_CHANNELS.agentTaskStatusChanged, handler)
  },
  onAgentTaskLogAppended: (listener: (payload: AgentTaskLogAppendedPayload) => void): (() => void) => {
    const handler = (_event: Electron.IpcRendererEvent, payload: AgentTaskLogAppendedPayload) => listener(payload)
    ipcRenderer.on(IPC_CHANNELS.agentTaskLogAppended, handler)
    return () => ipcRenderer.removeListener(IPC_CHANNELS.agentTaskLogAppended, handler)
  },
  onAgentScheduledTaskFired: (listener: (payload: AgentScheduledTaskFiredPayload) => void): (() => void) => {
    const handler = (_event: Electron.IpcRendererEvent, payload: AgentScheduledTaskFiredPayload) => listener(payload)
    ipcRenderer.on(IPC_CHANNELS.agentScheduledTaskFired, handler)
    return () => ipcRenderer.removeListener(IPC_CHANNELS.agentScheduledTaskFired, handler)
  },
  onAgentQueryStreamEvent: (listener: (payload: AgentStreamEvent) => void): (() => void) => {
    const handler = (_event: Electron.IpcRendererEvent, payload: AgentStreamEvent) => listener(payload)
    ipcRenderer.on(IPC_CHANNELS.agentQueryStreamEvent, handler)
    return () => ipcRenderer.removeListener(IPC_CHANNELS.agentQueryStreamEvent, handler)
  },

  // Runtime API
  getRuntimeStatus: (): Promise<IpcResponse<RuntimeStatusListResult>> =>
    ipcRenderer.invoke(IPC_CHANNELS.runtimeGetStatus),
  detectRuntime: (runtimeId: string): Promise<IpcResponse<RuntimeDetectSingleResult>> =>
    ipcRenderer.invoke(IPC_CHANNELS.runtimeDetect, { runtimeId }),
  healthCheckRuntime: (runtimeId: string): Promise<IpcResponse<RuntimeHealthSingleResult>> =>
    ipcRenderer.invoke(IPC_CHANNELS.runtimeHealthCheck, { runtimeId }),
  provisionRuntime: (input: RuntimeProvisionInput): Promise<IpcResponse<RuntimeProvisionSingleResult>> =>
    ipcRenderer.invoke(IPC_CHANNELS.runtimeProvision, input),
  onRuntimeStatusChanged: (listener: (payload: RuntimeStatusChangedPayload) => void): (() => void) => {
    const handler = (_event: Electron.IpcRendererEvent, payload: RuntimeStatusChangedPayload) => {
      listener(payload)
    }
    ipcRenderer.on(IPC_CHANNELS.runtimeStatusChanged, handler)
    return () => {
      ipcRenderer.removeListener(IPC_CHANNELS.runtimeStatusChanged, handler)
    }
  },
  getRuntimeProvisionProgress: (): Promise<IpcResponse<RuntimeProvisionProgressResult>> =>
    ipcRenderer.invoke(IPC_CHANNELS.runtimeProvisionProgressGet),
  onRuntimeProvisionProgressChanged: (listener: (payload: RuntimeProvisionProgressChangedPayload) => void): (() => void) => {
    const handler = (_event: Electron.IpcRendererEvent, payload: RuntimeProvisionProgressChangedPayload) => {
      listener(payload)
    }
    ipcRenderer.on(IPC_CHANNELS.runtimeProvisionProgressChanged, handler)
    return () => {
      ipcRenderer.removeListener(IPC_CHANNELS.runtimeProvisionProgressChanged, handler)
    }
  },
  getSandboxContainer: (): Promise<IpcResponse<SandboxContainerSnapshotResult>> =>
    ipcRenderer.invoke(IPC_CHANNELS.sandboxContainerGet),
  previewSandboxContainerInstall: (packages: string[], allowNetwork: boolean): Promise<IpcResponse<SandboxContainerInstallPreviewResult>> =>
    ipcRenderer.invoke(IPC_CHANNELS.sandboxContainerPreviewInstall, { packages, allowNetwork }),
  applySandboxContainerMutation: (input: SandboxContainerMutationInput): Promise<IpcResponse<SandboxContainerSnapshotResult>> =>
    ipcRenderer.invoke(IPC_CHANNELS.sandboxContainerMutate, input),
  clearSandboxContainerStorage: (input: SandboxContainerClearInput): Promise<IpcResponse<SandboxContainerSnapshotResult>> =>
    ipcRenderer.invoke(IPC_CHANNELS.sandboxContainerClear, input),
  resetSandboxContainer: (): Promise<IpcResponse<SandboxContainerSnapshotResult>> =>
    ipcRenderer.invoke(IPC_CHANNELS.sandboxContainerReset),
  onSandboxContainerChanged: (listener: (payload: SandboxContainerChangedPayload) => void): (() => void) => {
    const handler = (_event: Electron.IpcRendererEvent, payload: SandboxContainerChangedPayload) => listener(payload)
    ipcRenderer.on(IPC_CHANNELS.sandboxContainerChanged, handler)
    return () => ipcRenderer.removeListener(IPC_CHANNELS.sandboxContainerChanged, handler)
  },

  // AI Edit API
  startAiEdit: (input: AiEditRequest): Promise<IpcResponse<StartAiEditResult>> =>
    ipcRenderer.invoke(IPC_CHANNELS.aiEditStart, input),
  cancelAiEdit: (streamId: string): Promise<IpcResponse<CancelAiEditResult>> =>
    ipcRenderer.invoke(IPC_CHANNELS.aiEditCancel, { streamId }),
  respondAiEditClarify: (response: AiEditClarifyResponse): Promise<IpcResponse<{ ok: boolean }>> =>
    ipcRenderer.invoke(IPC_CHANNELS.aiEditClarifyResponse, response),
  respondAiEditPlanReview: (response: AiEditPlanReviewResponse): Promise<IpcResponse<{ ok: boolean }>> =>
    ipcRenderer.invoke(IPC_CHANNELS.aiEditPlanReviewResponse, response),
  onAiEditStreamEvent: (listener: (payload: AiEditStreamEvent) => void): (() => void) => {
    const handler = (_event: Electron.IpcRendererEvent, payload: AiEditStreamEvent) => listener(payload)
    ipcRenderer.on(IPC_CHANNELS.aiEditStreamEvent, handler)
    return () => ipcRenderer.removeListener(IPC_CHANNELS.aiEditStreamEvent, handler)
  },
}

contextBridge.exposeInMainWorld('workbench', api)
