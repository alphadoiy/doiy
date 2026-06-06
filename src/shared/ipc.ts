export type SupportedFileType = 'pdf' | 'md' | 'note' | 'web'

export type RuntimeCapability =
  | 'node.core'
  | 'python.core'
  | 'python.ml'
  | 'python.ocr'
  | 'python.science'
  | 'java.core'
  | 'java.tika'
  | string

export type RuntimeSource = 'system' | 'bundled' | 'conda' | 'venv' | 'custom'

export interface RuntimeDetectResult {
  available: boolean
  version?: string
  executablePath?: string
  source?: RuntimeSource
  error?: string
}

export interface RuntimeProvisionResult {
  success: boolean
  runtimePath?: string
  error?: string
}

export interface RuntimeHealthCheckResult {
  healthy: boolean
  latencyMs: number
  version?: string
  capabilities: RuntimeCapability[]
  error?: string
}

export interface RuntimeStatusSnapshot {
  id: string
  displayName: string
  capabilities: RuntimeCapability[]
  detect: RuntimeDetectResult
  health?: RuntimeHealthCheckResult
}

export interface RuntimeProvisionInput {
  runtimeId: string
}

export type RuntimeStatusListResult = { runtimes: RuntimeStatusSnapshot[] }
export type RuntimeDetectSingleResult = { runtime: RuntimeStatusSnapshot }
export type RuntimeHealthSingleResult = { health: RuntimeHealthCheckResult }
export type RuntimeProvisionSingleResult = { result: RuntimeProvisionResult }
export type RuntimeStatusChangedPayload = {
  runtimes: RuntimeStatusSnapshot[]
  updatedAt: number
}

export type RendererLogInput = {
  level: 'debug' | 'info' | 'warn' | 'error'
  module: string
  message: string
  data?: Record<string, unknown>
  timestamp?: number
}

export type DiagnosticBundleInput = {
  sinceMinutes?: number
  streamId?: string
  sessionId?: string
  runId?: string
  note?: string
}

export type DiagnosticBundleResult = {
  path: string
}

export type RuntimeProvisionPhase =
  | 'idle'
  | 'scheduled'
  | 'fingerprint'
  | 'venv-create'
  | 'ensurepip'
  | 'pip-install'
  | 'publish-status'
  | 'complete'
  | 'failed'

export type RuntimeProvisionProgressSnapshot = {
  runtimeId: string
  phase: RuntimeProvisionPhase
  label: string
  detail?: string
  progress: number
  startedAt?: number
  updatedAt: number
  finishedAt?: number
  elapsedMs?: number
  phaseElapsedMs?: number
  error?: string
}

export type RuntimeProvisionProgressResult = {
  progress: RuntimeProvisionProgressSnapshot
}

export type RuntimeProvisionProgressChangedPayload = {
  progress: RuntimeProvisionProgressSnapshot
}

export type PythonSandboxStorageCategory =
  | 'venv'
  | 'capability-packs'
  | 'downloads'
  | 'pip-cache'
  | 'temp'
  | 'bundled-readonly'

export type PythonSandboxStorageItem = {
  category: PythonSandboxStorageCategory
  label: string
  bytes: number
  clearable: boolean
}

export type PythonSandboxPackage = {
  name: string
  version: string
  summary?: string
  source: 'base' | 'user' | 'capability-pack' | 'dependency'
  bytes: number
  protected: boolean
  requested: boolean
  reverseDependencies: string[]
}

export type PythonCapabilityPackId =
  | 'document-rendering'
  | 'browser-automation'
  | 'media-processing'

export type PythonCapabilityPack = {
  id: PythonCapabilityPackId
  label: string
  description: string
  installed: boolean
  version: string
  packages: string[]
  nativeHints: string[]
  downloadBytes?: number
  diskBytes: number
  signatureStatus: 'missing' | 'verified' | 'unavailable'
}

export type PythonSandboxOperation = {
  kind: 'install' | 'uninstall' | 'install-pack' | 'uninstall-pack' | 'clear' | 'reset'
  label: string
  startedAt: number
}

export type PythonSandboxSnapshot = {
  healthy: boolean
  pythonVersion?: string
  totalBytes: number
  storage: PythonSandboxStorageItem[]
  packages: PythonSandboxPackage[]
  capabilityPacks: PythonCapabilityPack[]
  operation?: PythonSandboxOperation
  error?: string
  updatedAt: number
}

export type PythonSandboxInstallPreview = {
  requested: string[]
  source: 'offline' | 'network'
  installs: Array<{ name: string; version: string; requested: boolean; downloadUrl?: string }>
}

export type PythonSandboxMutationInput =
  | { kind: 'install'; packages: string[]; allowNetwork: boolean }
  | { kind: 'uninstall'; packages: string[] }
  | { kind: 'install-pack'; packId: PythonCapabilityPackId; allowNetwork: boolean }
  | { kind: 'uninstall-pack'; packId: PythonCapabilityPackId }

export type PythonSandboxClearInput = {
  category: Extract<PythonSandboxStorageCategory, 'downloads' | 'pip-cache' | 'temp'>
}

export type PythonSandboxSnapshotResult = { snapshot: PythonSandboxSnapshot }
export type PythonSandboxInstallPreviewResult = { preview: PythonSandboxInstallPreview }
export type PythonSandboxChangedPayload = { snapshot: PythonSandboxSnapshot }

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

export type SidebarItemId = 'knowledge' | 'notes' | 'chat' | 'artifacts' | 'skills' | 'settings'

export type MarkdownDocRef = {
  provider: 'wiki'
  slug: string
  title: string
}

export type ArtifactFileKind = 'pdf' | 'markdown' | 'html' | 'image' | 'spreadsheet' | 'presentation' | 'text' | 'archive' | 'other'

export type ArtifactRef = {
  id: string
  title: string
  path: string
  kind: ArtifactFileKind
  mimeType: string
  fileSize: number
  updatedAt: number
  sourceToolCallId?: string
  sourceToolName?: string
}

export type ArtifactReadInput = {
  path: string
}

export type ArtifactDeleteInput = {
  path: string
}

export type ArtifactListResult = {
  artifacts: ArtifactRef[]
}

export type ArtifactReadResult = {
  artifact: ArtifactRef
  content: ArrayBuffer | string
}

export type ArtifactDeleteResult = {
  artifact: ArtifactRef
}

export type Tab = {
  id: string
  title: string
  active?: boolean
  sidebarId?: SidebarItemId
  viewerDocId?: string
  viewerUrl?: string
  markdownDoc?: MarkdownDocRef
  artifact?: ArtifactRef
  reloadToken?: number
}

export type TabCreateInput = {
  title?: string
  sidebarId?: SidebarItemId
  viewerDocId?: string
  viewerUrl?: string
  markdownDoc?: MarkdownDocRef
  artifact?: ArtifactRef
}

export type TabCreateResult = { tab: Tab }
export type TabResult = { tabId: string }

export const KNOWLEDGE_WIKI_SPECIAL_FOLDER_ID = '__wiki_special__'

export type FolderKind = 'normal' | 'wiki-special'

export type Folder = {
  id: string
  name: string
  parentId: string | null
  createdAt: number
  updatedAt: number
  itemCount?: number
  kind?: FolderKind
  isProtected?: boolean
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

export type DocumentWikiStatus = {
  documentId: string
  status: 'compiling' | 'succeeded' | 'failed'
  errorCode?: string | null
  errorMessage?: string | null
  updatedAt: number
}

export type DocumentWikiStatusResult = { status: DocumentWikiStatus | null }
export type DocumentPipelineThumbnailStatus = {
  status: 'pending' | 'generating' | 'ready' | 'failed'
  path: string | null
}
export type DocumentPipelineChangedPayload = {
  documentId: string
  folderId: string | null
  index?: DocumentIndexStatus
  wiki?: DocumentWikiStatus
  thumbnail?: DocumentPipelineThumbnailStatus
}

export type DocumentListResult = {
  documents: Document[]
  indexStatusByDocumentId: Record<string, DocumentIndexStatus | null>
  wikiStatusByDocumentId: Record<string, DocumentWikiStatus | null>
}
export type WikiFileEntry = {
  slug: string
  title: string
  updatedAt: number
}
export type WikiFileListResult = { files: WikiFileEntry[] }
export type WikiFileReadResult = { file: WikiFileEntry; content: string }
export type WikiFileSaveResult = { file: WikiFileEntry }
export type DocumentResult = { document: Document }
export type DocumentsResult = { documents: Document[] }
export type WikiCleanupScheduleResult = {
  required: boolean
  queued: boolean
  jobId?: string
  sourceId?: string
  sourceName?: string
}
export type DocumentDeleteResult = {
  success: boolean
  documentId: string
  wikiCleanup?: WikiCleanupScheduleResult
}
export type DocumentContentResult = { content: ArrayBuffer | string; mimeType: string; document: Document }
export type TwitterImportPrepareResult = { supported: boolean; reason?: string }
export type OpenWebDocumentResult = { documentId: string; url: string }

export type ThumbnailPathResult = { path: string; dataUrl?: string }
export type ThumbnailRegenerateResult = { success: boolean; documentId: string }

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
export type NoteDeleteResult = {
  success: boolean
  noteId: string
  /** Knowledge-base documents (imported from this note) removed during delete */
  deletedKnowledgeDocumentIds: string[]
  /** Wiki cleanup scheduling status keyed by deleted knowledge document id */
  wikiCleanupByDocumentId?: Record<string, WikiCleanupScheduleResult>
}

export type AnnotationStatus = 'attached' | 'relocated' | 'orphaned' | 'resolved'

export type AnchorPayloadV1 = {
  version: 1
  runtime: {
    markIds: string[]
    noteRevision?: number
  }
  selectors: {
    textQuote?: {
      exact: string
      prefix?: string
      suffix?: string
    }
    textPosition?: {
      start: number
      end: number
      basis: 'normalized-plain-text-v1'
    }
    nodePath?: {
      startPath: number[]
      startOffset: number
      endPath: number[]
      endOffset: number
    }
  }
  metadata: {
    createdFrom: 'selection' | 'import' | 'migration'
    resolverVersion?: number
    lastResolvedAt?: number
    lastResolveReason?: string
  }
}

export type Annotation = {
  id: string
  noteId: string
  status: AnnotationStatus
  anchorVersion: number
  anchor: AnchorPayloadV1
  confidence: number | null
  createdBy: string | null
  createdAt: number
  updatedAt: number
  resolvedAt: number | null
}

export type AnnotationComment = {
  id: string
  annotationId: string
  body: string
  authorId: string | null
  createdAt: number
  updatedAt: number
  deletedAt: number | null
}

export type AnnotationThread = {
  annotation: Annotation
  comments: AnnotationComment[]
}

export type ReanchorSummary = {
  updated: number
  orphaned: number
  relocated: number
}

export type CreateAnnotationFromSelectionInput = {
  noteId: string
  anchor: AnchorPayloadV1
  draftComment?: string
}

export type AddAnnotationCommentInput = {
  annotationId: string
  body: string
}

export type UpdateAnnotationStatusInput = {
  annotationId: string
  status: 'resolved' | 'attached'
}

export type DeleteAnnotationCommentInput = {
  annotationId: string
  commentId: string
}

export type ReanchorNoteInput = {
  noteId: string
  strategy?: 'runtime-first-v1'
}

export type AnnotationThreadListResult = { annotations: AnnotationThread[] }
export type AnnotationThreadResult = { annotation: AnnotationThread }
export type AnnotationCommentResult = { comment: AnnotationComment }
export type AnnotationDeleteCommentResult = { success: boolean; annotationId: string; commentId: string }
export type AnnotationReanchorResult = { summary: ReanchorSummary }

export type AnnotationStatusChangedPayload = {
  thread: AnnotationThread
}

export type AnnotationCommentAppendedPayload = {
  annotationId: string
  comment: AnnotationComment
}

export type AnnotationAnchorRelocatedPayload = {
  annotation: Annotation
}

export type ProviderSettings = {
  providerName: string
  baseUrl: string
  hasToken: boolean
}

export type UpdateProviderSettingsInput = {
  providerName?: string
  baseUrl: string
  token?: string
}

export type ProviderSettingsResult = { settings: ProviderSettings }
export type SaveProviderSettingsResult = { settings: ProviderSettings }

export type ChatModelSettings = {
  model: string
}

export type UpdateChatModelSettingsInput = {
  model: string
}

export type ChatModelSettingsResult = { settings: ChatModelSettings }
export type SaveChatModelSettingsResult = { settings: ChatModelSettings }

export type EmbeddingSettings = {
  model: string
  baseUrl: string
  hasToken: boolean
  dimensions?: number
}

export type UpdateEmbeddingSettingsInput = {
  model: string
  baseUrl: string
  token?: string
  dimensions?: number
}

export type EmbeddingSettingsResult = { settings: EmbeddingSettings }
export type SaveEmbeddingSettingsResult = { settings: EmbeddingSettings }

export type SettingsChangedPayload = {
  provider?: ProviderSettings
  chatModel?: ChatModelSettings
  embedding?: EmbeddingSettings
}

export type DocumentIndexStatus = {
  documentId: string
  status: 'pending' | 'indexing' | 'ready' | 'failed' | 'stale' | 'skipped'
  chunkCount: number
  contentVersion?: string
  indexedVersion?: string
  activeJobId?: string | null
  lastIndexedAt?: number | null
  errorMessage?: string | null
  updatedAt: number
}

export type DocumentIndexStatusResult = { status: DocumentIndexStatus | null }
export type AgentTaskType =
  | 'query'
  | 'ingest'
  | 'lint'
  | 'extract'
  | 'write'
  | 'verification'
  | 'rebuild_index'
  | 'wiki_compile'
  | 'wiki_cleanup'
  | 'wiki_persist_insight'

export type AgentTaskStatus =
  | 'queued'
  | 'running'
  | 'succeeded'
  | 'failed'
  | 'cancelled'
  | 'retrying'

export type AgentCitation = {
  documentId: string
  documentName?: string
  startOffset?: number
  endOffset?: number
  offsetScope?: 'document' | 'region'
  page?: number
  paragraph?: number
  quote?: string
  chunkId?: string
}

export type AgentQueryRequest = {
  question: string
  contextDocumentIds?: string[]
  mode?: 'global' | 'focused'
}

export type AgentQueryResult = {
  answer: string
  citations: AgentCitation[]
  runId: string
}

export type AgentJob = {
  id: string
  taskType: AgentTaskType
  status: AgentTaskStatus
  payload: Record<string, unknown>
  result?: Record<string, unknown>
  error?: { code: string; message: string; details?: unknown }
  traceId: string
  runId?: string
  attempt: number
  maxAttempts: number
  nextRetryAt?: number
  createdAt: number
  updatedAt: number
  startedAt?: number
  finishedAt?: number
}

export type AgentTaskStatusChangedPayload = {
  jobId: string
  taskType: AgentTaskType
  status: AgentTaskStatus
  updatedAt: number
  errorCode?: string
}

export type AgentTaskLogAppendedPayload = {
  jobId: string
  runId: string
  line: string
  timestamp: number
}

export type AgentScheduledTaskFiredPayload = {
  taskId: string
  taskType: AgentTaskType
  firedAt: number
}

export type StartAgentJobInput = {
  taskType: AgentTaskType
  payload?: Record<string, unknown>
  idempotencyKey?: string
  maxAttempts?: number
}

export type ListAgentJobsInput = {
  status?: AgentTaskStatus
  taskType?: AgentTaskType
  limit?: number
}

export type AgentJobResult = { job: AgentJob }
export type AgentJobListResult = { jobs: AgentJob[] }
export type CancelAgentJobResult = { success: boolean; jobId: string }
export type AgentQueryResponseResult = { result: AgentQueryResult }

export type AgentStreamLifecycleStage = 'start' | 'update' | 'complete'

export type StartAgentQueryStreamInput = {
  question: string
  contextDocumentIds?: string[]
  mode?: 'global' | 'focused'
  pipelineMode?: ChatPipelineMode
  wikiWriteback?: boolean
  idempotencyKey?: string
  clientViewId?: string
}

export type AgentQueryStreamStartResult = {
  streamId: string
  job: AgentJob
}

export type CancelAgentQueryStreamResult = {
  success: boolean
  streamId: string
}

export type AgentRuntimeStatus =
  | 'idle'
  | 'starting'
  | 'running'
  | 'waiting_for_approval'
  | 'waiting_for_clarification'
  | 'cancelling'
  | 'cancelled'
  | 'succeeded'
  | 'failed'
  | 'interrupted'

export type AgentRuntimeToolCallStatus =
  | 'detected'
  | 'input_streaming'
  | 'running'
  | 'succeeded'
  | 'failed'

export type AgentRuntimeToolCallSnapshot = {
  toolCallId: string
  toolName: string
  status: AgentRuntimeToolCallStatus
  startedAt: number
  updatedAt: number
  inputPreview?: string
  outputPreview?: string
  error?: IpcError
}

export type AgentRuntimeCurrentInstruction = {
  type: string
  startedAt: number
  label?: string
}

export type AgentRuntimeUsageSnapshot = {
  inputTokens: number
  outputTokens: number
  totalTokens: number
  toolCallCount: number
  stepCount: number
  durationMs?: number
}

export type AgentRuntimeInterruptionSnapshot = {
  reason: string
  interruptedAt: number
  canResume: boolean
}

export type AgentRuntimeStatusSnapshot = {
  id: string
  operationId: string
  jobId?: string
  runId?: string
  taskType?: AgentTaskType
  status: AgentRuntimeStatus
  phase: string
  currentInstruction?: AgentRuntimeCurrentInstruction
  activeToolCalls: Record<string, AgentRuntimeToolCallSnapshot>
  usage: AgentRuntimeUsageSnapshot
  interruption?: AgentRuntimeInterruptionSnapshot
  error?: IpcError
  metadata?: Record<string, unknown>
  createdAt: number
  updatedAt: number
  startedAt?: number
  finishedAt?: number
}

export type AgentRuntimeStatusListResult = {
  active: AgentRuntimeStatusSnapshot[]
  recent: AgentRuntimeStatusSnapshot[]
}

export type AgentRuntimeStatusChangedPayload = {
  snapshot: AgentRuntimeStatusSnapshot
  updatedAt: number
}

export type AgentStreamEventBase = {
  eventId: string
  streamId: string
  jobId: string
  traceId: string
  runId?: string
  clientViewId?: string
  kind: string
  stage: AgentStreamLifecycleStage
  seq: number
  version: 1
  timestamp: number
}

export type AgentStreamEventPayloadMap = {
  'agent.query.start': {
    question: string
    mode: 'global' | 'focused'
    contextDocumentIds?: string[]
  }
  'agent.query.meta': {
    citations: AgentCitation[]
  }
  'agent.query.pi.event': {
    event: PiAgentStreamEvent
  }
  'agent.query.complete': {
    final?: AgentQueryResult
    finishReason: 'stop' | 'length' | 'cancelled' | 'error'
    error?: IpcError
  }
}

export type AgentStreamEventKind = keyof AgentStreamEventPayloadMap

export type AgentStreamEvent<K extends AgentStreamEventKind = AgentStreamEventKind> = AgentStreamEventBase & {
  kind: K
  payload: AgentStreamEventPayloadMap[K]
}

export type ChatMessageRole = 'system' | 'user' | 'assistant' | 'tool'

export type ChatMessageStatus = 'streaming' | 'done' | 'error' | 'cancelled'

export type ChatSessionTitleSource = 'auto' | 'manual'

export type ChatMessageTextPart = {
  type: 'text'
  text: string
}

export type ChatMessageThinkingPart = {
  type: 'thinking'
  text: string
}

export type ToolCallDisplayVariant = 'read' | 'search' | 'write' | 'run' | 'web' | 'plan' | 'generic'

export type ToolCallDisplay = {
  title: string
  detail?: string
  expandable?: boolean
  defaultExpanded?: boolean
  variant?: ToolCallDisplayVariant
}

export type ChatToolApprovalStatus = 'pending' | 'approved' | 'rejected'

export type ChatToolApproval = {
  approvalId: string
  kind?: 'tool-call'
  toolCallId: string
  toolName: string
  riskLevel: 'safe' | 'review' | 'dangerous'
  reason: string
  status: ChatToolApprovalStatus
  details?: unknown
}

export type PiToolApprovalRequest = {
  approvalId: string
  kind: 'tool-call'
  reason: string
  riskLevel: 'safe' | 'review' | 'dangerous'
  toolCallId: string
  toolName: string
  args: unknown
  details?: unknown
}

export type ChatMessageToolPart = {
  type: 'tool'
  toolCallId: string
  toolName: string
  status: 'running' | 'done' | 'error'
  input?: string
  output?: string
  display?: ToolCallDisplay
  approval?: ChatToolApproval
}

export type ChatMessageCitationPart = {
  type: 'citation'
  title: string
  documentId?: string
  documentName?: string
  startOffset?: number
  endOffset?: number
  offsetScope?: 'document' | 'region'
  page?: number
  paragraph?: number
  url?: string
  quote?: string
}

export type ChatMessageArtifactPart = {
  type: 'artifact'
  artifact: ArtifactRef
}

export type ChatMessageErrorPart = {
  type: 'error'
  message: string
}

export type ChatMessageInputDocumentPart = {
  type: 'input_document'
  document: RichInputDocument
}

export type ChatMessagePipelinePart = {
  type: 'pipeline'
  mode: ChatPipelineMode
  wikiWriteback?: boolean
}

export type ChatMessagePart =
  | ChatMessageTextPart
  | ChatMessageThinkingPart
  | ChatMessageToolPart
  | ChatMessageCitationPart
  | ChatMessageArtifactPart
  | ChatMessageErrorPart
  | ChatMessageInputDocumentPart
  | ChatMessagePipelinePart

export type ChatSession = {
  id: string
  title: string
  titleSource: ChatSessionTitleSource
  createdAt: number
  updatedAt: number
  lastMessageAt: number
  archivedAt: number | null
}

export type ChatMessage = {
  id: string
  sessionId: string
  role: ChatMessageRole
  parts: ChatMessagePart[]
  status: ChatMessageStatus
  providerMessageId?: string | null
  errorCode?: string | null
  errorMessage?: string | null
  createdAt: number
  updatedAt: number
}

export type ListChatSessionsResult = {
  sessions: ChatSession[]
}

export type CreateChatSessionInput = {
  title?: string
}

export type CreateChatSessionResult = {
  session: ChatSession
}

export type RenameChatSessionInput = {
  sessionId: string
  title: string
}

export type RenameChatSessionResult = {
  session: ChatSession
}

export type DeleteChatSessionInput = {
  sessionId: string
}

export type DeleteChatSessionResult = {
  success: boolean
  sessionId: string
}

export type ListChatMessagesInput = {
  sessionId: string
}

export type ListChatMessagesResult = {
  messages: ChatMessage[]
}

export type SkillMention = {
  slug: string
  name: string
  description?: string
}

export type RichInputSkillMentionNode = {
  type: 'skill'
  slug: string
  name: string
  description?: string
}

export type RichInputTextNode = {
  type: 'text'
  text: string
}

export type RichInputDocumentNode = RichInputTextNode | RichInputSkillMentionNode

export type RichInputDocument = {
  version: 1
  nodes: RichInputDocumentNode[]
}

export type RichInputSubmitPayload = {
  text: string
  skills: SkillMention[]
  document: RichInputDocument
  thinkingEnabled?: boolean
}

export type SkillFileEntry = {
  path: string
  kind: 'file' | 'directory'
  size?: number
  updatedAt: number
}

export type SkillRuntimeManifestStatus =
  | 'instruction-only'
  | 'ready'
  | 'needs-runtime'
  | 'unsupported'

export type SkillRuntimePermission = {
  filesystem: Array<'skill' | 'workspace-read' | 'workspace-write' | 'artifacts' | 'temp'>
  network: boolean | 'ask'
  shell: boolean | 'ask'
  secrets: string[]
}

export type SkillRuntimeAction = {
  id: string
  label: string
  runtime: 'python' | 'node' | 'shell' | 'unknown'
  entrypoint: string
  argsHint?: string[]
  outputs: string[]
  source: 'author' | 'detected'
}

export type SkillResolvedRuntimeManifest = {
  schemaVersion: 1
  slug: string
  generatedAt: number
  generatorVersion: string
  skillFingerprint: string
  status: SkillRuntimeManifestStatus
  capabilityPacks: PythonCapabilityPackId[]
  runtimes: Array<'python' | 'node' | 'shell'>
  python: {
    imports: string[]
    packages: string[]
    missingPackages: string[]
    requirementsFiles: string[]
    optionalPackages: string[]
    nativeHints: string[]
  }
  node: {
    packageFiles: string[]
    packages: string[]
  }
  actions: SkillRuntimeAction[]
  permissions: SkillRuntimePermission
  outputs: string[]
  diagnostics: string[]
}

export type SkillSummary = {
  slug: string
  name: string
  description: string
  enabled: boolean
  path: string
  fileCount: number
  createdAt: number
  updatedAt: number
  runtimeManifest?: SkillResolvedRuntimeManifest
}

export type SkillDetail = SkillSummary & {
  skillMd: string
  files: SkillFileEntry[]
}

export type SkillListResult = { skills: SkillSummary[] }
export type SkillResult = { skill: SkillDetail }
export type SkillImportResult = { skills: SkillDetail[] }

export type SkillsChangedPayload = {
  action: 'create' | 'update' | 'toggle' | 'delete' | 'import' | 'seed'
  slugs: string[]
  timestamp: number
}

export type CreateSkillInput = {
  name: string
  description?: string
  content?: string
  enabled?: boolean
}

export type UpdateSkillInput = {
  slug: string
  name?: string
  description?: string
  skillMd?: string
  enabled?: boolean
}

export type SkillSlugInput = {
  slug: string
}

export type ToggleSkillInput = {
  slug: string
  enabled: boolean
}

export type ImportSkillZipInput = {
  filePaths?: string[]
}

export type ImportSkillFromGithubInput = {
  url: string
  ref?: string
}

export type ChatPipelineMode = 'default' | 'knowledge' | 'wiki'

export type ChatPipelineModeConfig = {
  id: ChatPipelineMode
  label: string
  description: string
  icon: string
}

export type StartChatStreamInput = {
  sessionId?: string
  message: string
  selectedSkills?: SkillMention[]
  inputDocument?: RichInputDocument
  thinkingEnabled?: boolean
  model?: string
  mode?: ChatPipelineMode
  wikiWriteback?: boolean
  clientViewId?: string
}

export type StartChatStreamResult = {
  streamId: string
  session: ChatSession
  userMessage: ChatMessage
  assistantMessage: ChatMessage
  debugLogPath?: string
}

export type CancelChatStreamInput = {
  streamId: string
}

export type CancelChatStreamResult = {
  success: boolean
  streamId: string
}

export type ChatToolApprovalDecisionInput = {
  streamId: string
  approvalId: string
  toolCallId: string
  reason?: string
}

export type ChatToolApprovalDecisionResult = {
  success: boolean
  streamId: string
  approvalId: string
}

export type ChatStreamEventLifecycleStage = 'start' | 'update' | 'complete'

export type ChatStreamEventBase = {
  eventId: string
  streamId: string
  sessionId: string
  messageId: string
  seq: number
  stage: ChatStreamEventLifecycleStage
  kind: string
  version: 1
  timestamp: number
  clientViewId?: string
}

export type PiAgentMessageSnapshot = {
  role: string
  content?: unknown
  timestamp?: number
  [key: string]: unknown
}

export type PiAssistantMessageStreamEvent = {
  type: string
  [key: string]: unknown
}

export type PiAgentStreamEvent =
  | { type: 'agent_start' }
  | { type: 'agent_end'; messages: PiAgentMessageSnapshot[] }
  | { type: 'turn_start' }
  | { type: 'turn_end'; message: PiAgentMessageSnapshot; toolResults: PiAgentMessageSnapshot[] }
  | { type: 'message_start'; message: PiAgentMessageSnapshot }
  | { type: 'message_update'; message: PiAgentMessageSnapshot; assistantMessageEvent: PiAssistantMessageStreamEvent }
  | { type: 'message_end'; message: PiAgentMessageSnapshot }
  | { type: 'tool_execution_start'; toolCallId: string; toolName: string; args: unknown }
  | { type: 'tool_execution_update'; toolCallId: string; toolName: string; args: unknown; partialResult: unknown }
  | { type: 'tool_execution_end'; toolCallId: string; toolName: string; result: unknown; isError: boolean }
  | { type: 'tool_approval_required'; approval: ChatToolApproval; inputPreview?: string }

export type ChatStreamEventPayloadMap = {
  'chat.stream.started': {
    session: ChatSession
    userMessage: ChatMessage
    assistantMessage: ChatMessage
  }
  'chat.pi.event': {
    event: PiAgentStreamEvent
  }
  'chat.stream.meta': {
    model?: string
    usage?: {
      inputTokens?: number
      outputTokens?: number
      totalTokens?: number
    }
  }
  'chat.session.updated': {
    session: ChatSession
  }
  'chat.stream.completed': {
    message: ChatMessage
    finishReason: 'stop' | 'length' | 'cancelled' | 'error'
  }
  'chat.stream.error': {
    message: ChatMessage
    error: IpcError
  }
  'chat.stream.cancelled': {
    message: ChatMessage
  }
}

export type ChatStreamEventKind = keyof ChatStreamEventPayloadMap

export type ChatStreamEvent<K extends ChatStreamEventKind = ChatStreamEventKind> = ChatStreamEventBase & {
  kind: K
  payload: ChatStreamEventPayloadMap[K]
}

// AI Edit types
export type AiEditRequest = {
  command: string
  docMarkdown: string
  selectionMarkdown?: string
  selectionRange?: { from: number; to: number }
}

export type PlanStepStatus = 'pending' | 'in_progress' | 'completed' | 'skipped'

export type AiEditIntent =
  | 'polish'
  | 'summarize'
  | 'continue'
  | 'expand'
  | 'shorten'
  | 'translate'
  | 'restructure'
  | 'custom'

export type AiEditScopeKind = 'selection' | 'paragraph' | 'section' | 'document' | 'append'

export type AiEditOperation = 'replace' | 'insert_after' | 'insert_before' | 'append' | 'rewrite'

export type AiEditPlanStep = {
  id: string
  title: string
  target: string
  displayText?: string
  operation: AiEditOperation
  expectedChange: string
  acceptanceCriteria: string[]
}

export type AiEditPlan = {
  intent: AiEditIntent
  scope: {
    kind: AiEditScopeKind
    anchor?: string
    displayText?: string
    reason: string
  }
  userGoal: string
  assumptions: string[]
  requiresApproval: boolean
  approvalReason?: string
  clarificationNeeded: boolean
  clarificationQuestion?: string
  steps: AiEditPlanStep[]
  risks: string[]
  verificationChecklist: string[]
}

export type PlanStep = {
  index: number
  id?: string
  target: string
  displayText?: string
  rationale: string
  title?: string
  operation?: AiEditOperation
  expectedChange?: string
  acceptanceCriteria?: string[]
  status: PlanStepStatus
}

export type AiEditClarifyOption = {
  id: string
  label: string
  description?: string
  isDefault?: boolean
}

export type AiEditClarifyRequest = {
  questionId: string
  question: string
  context?: string
  options: AiEditClarifyOption[]
  allowCustom?: boolean
}

export type AiEditClarifyResponse = {
  questionId: string
  selectedOptionId: string
  customInput?: string
}

export type AiEditPlanReviewRequest = {
  planId: string
  plan: AiEditPlan
}

export type AiEditPlanReviewResponse = {
  planId: string
  action: 'approve' | 'revise' | 'cancel'
  feedback?: string
}

export type AiEditStreamEventKind =
  | 'ai-edit.tool.start'
  | 'ai-edit.tool.complete'
  | 'ai-edit.text_delta'
  | 'ai-edit.review.draft'
  | 'ai-edit.completed'
  | 'ai-edit.error'
  | 'ai-edit.clarify'
  | 'ai-edit.plan.created'
  | 'ai-edit.plan.review'
  | 'ai-edit.plan.step_update'

type AiEditEventBase = { streamId: string }

export type AiEditReviewOperationKind = 'replace' | 'insert_before' | 'insert_after' | 'append' | 'rewrite'

export type AiEditReviewOperation = {
  id: string
  tool: string
  operation: AiEditReviewOperationKind
  description?: string
  beforeMarkdown: string
  afterMarkdown: string
}

export type AiEditStreamEventPayloadMap = {
  'ai-edit.tool.start': { toolName: string }
  'ai-edit.tool.complete': { toolName: string; toolDescription?: string }
  'ai-edit.text_delta': { delta: string }
  'ai-edit.review.draft': { draftMarkdown: string; operations?: AiEditReviewOperation[] }
  'ai-edit.completed': { finalMarkdown: string; operations?: AiEditReviewOperation[] }
  'ai-edit.error': { error: string }
  'ai-edit.clarify': { clarifyRequest: AiEditClarifyRequest }
  'ai-edit.plan.created': { steps: PlanStep[]; plan?: AiEditPlan }
  'ai-edit.plan.review': { reviewRequest: AiEditPlanReviewRequest }
  'ai-edit.plan.step_update': { stepIndex: number; status: PlanStepStatus }
}

export type AiEditStreamEvent = AiEditEventBase & {
  [K in AiEditStreamEventKind]: { kind: K; payload: AiEditStreamEventPayloadMap[K] }
}[AiEditStreamEventKind]

export type StartAiEditResult = { streamId: string }
export type CancelAiEditResult = { success: boolean; streamId: string }

export interface WorkbenchApi {
  getWindowState: () => Promise<IpcResponse<WindowState>>
  togglePin: (next?: boolean) => Promise<IpcResponse<WindowPinState>>
  controlWindow: (action: WindowControlAction) => Promise<IpcResponse<WindowControlResult>>

  newTab: (input?: TabCreateInput) => Promise<IpcResponse<TabCreateResult>>
  activateTab: (tabId: string) => Promise<IpcResponse<TabResult>>
  closeTab: (tabId: string) => Promise<IpcResponse<TabResult>>
  showTabContextMenu: (tabId: string, isHome: boolean) => Promise<IpcResponse<{ action: TabContextMenuAction }>>
  listArtifacts: () => Promise<IpcResponse<ArtifactListResult>>
  readArtifact: (input: ArtifactReadInput) => Promise<IpcResponse<ArtifactReadResult>>
  deleteArtifact: (input: ArtifactDeleteInput) => Promise<IpcResponse<ArtifactDeleteResult>>

  listFolders: () => Promise<IpcResponse<FolderListResult>>
  createFolder: (name: string, parentId?: string | null) => Promise<IpcResponse<FolderResult>>
  renameFolder: (folderId: string, newName: string) => Promise<IpcResponse<FolderResult>>
  deleteFolder: (folderId: string) => Promise<IpcResponse<FolderDeleteResult>>
  moveFolder: (folderId: string, newParentId: string | null) => Promise<IpcResponse<FolderResult>>

  listWikiFiles: () => Promise<IpcResponse<WikiFileListResult>>
  readWikiFile: (slug: string) => Promise<IpcResponse<WikiFileReadResult>>
  saveWikiFile: (slug: string, content: string) => Promise<IpcResponse<WikiFileSaveResult>>

  listDocuments: (folderId: string) => Promise<IpcResponse<DocumentListResult>>
  listDocumentsForNote: (noteId: string) => Promise<IpcResponse<DocumentListResult>>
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
  getDocumentIndexStatus: (documentId: string) => Promise<IpcResponse<DocumentIndexStatusResult>>
  getDocumentWikiStatus: (documentId: string) => Promise<IpcResponse<DocumentWikiStatusResult>>
  onDocumentPipelineChanged: (listener: (payload: DocumentPipelineChangedPayload) => void) => (() => void)
  retryWikiCompile: (documentId: string) => Promise<IpcResponse<{ ok: true }>>
  retryDocumentIngest: (documentId: string) => Promise<IpcResponse<{ ok: true }>>

  getThumbnailPath: (documentId: string) => Promise<IpcResponse<ThumbnailPathResult>>
  regenerateThumbnail: (documentId: string) => Promise<IpcResponse<ThumbnailRegenerateResult>>

  listNotes: () => Promise<IpcResponse<NotesResult>>
  getNote: (id: string) => Promise<IpcResponse<NoteResult>>
  createNote: (input: CreateNoteInput) => Promise<IpcResponse<NoteResult>>
  updateNote: (id: string, input: UpdateNoteInput) => Promise<IpcResponse<NoteResult>>
  deleteNote: (id: string) => Promise<IpcResponse<NoteDeleteResult>>
  createNoteFromDocument: (documentId: string, title: string) => Promise<IpcResponse<NoteResult>>
  getNotesForDocument: (documentId: string) => Promise<IpcResponse<NotesResult>>

  listAnnotationsForNote: (noteId: string) => Promise<IpcResponse<AnnotationThreadListResult>>
  createAnnotationFromSelection: (
    input: CreateAnnotationFromSelectionInput
  ) => Promise<IpcResponse<AnnotationThreadResult>>
  addAnnotationComment: (input: AddAnnotationCommentInput) => Promise<IpcResponse<AnnotationCommentResult>>
  updateAnnotationStatus: (input: UpdateAnnotationStatusInput) => Promise<IpcResponse<AnnotationThreadResult>>
  deleteAnnotationComment: (input: DeleteAnnotationCommentInput) => Promise<IpcResponse<AnnotationDeleteCommentResult>>
  reanchorAnnotationsForNote: (input: ReanchorNoteInput) => Promise<IpcResponse<AnnotationReanchorResult>>
  onAnnotationStatusChanged: (listener: (payload: AnnotationStatusChangedPayload) => void) => (() => void)
  onAnnotationCommentAppended: (listener: (payload: AnnotationCommentAppendedPayload) => void) => (() => void)
  onAnnotationAnchorRelocated: (listener: (payload: AnnotationAnchorRelocatedPayload) => void) => (() => void)

  getProviderSettings: () => Promise<IpcResponse<ProviderSettingsResult>>
  saveProviderSettings: (input: UpdateProviderSettingsInput) => Promise<IpcResponse<SaveProviderSettingsResult>>
  getChatModelSettings: () => Promise<IpcResponse<ChatModelSettingsResult>>
  saveChatModelSettings: (input: UpdateChatModelSettingsInput) => Promise<IpcResponse<SaveChatModelSettingsResult>>
  getEmbeddingSettings: () => Promise<IpcResponse<EmbeddingSettingsResult>>
  saveEmbeddingSettings: (input: UpdateEmbeddingSettingsInput) => Promise<IpcResponse<SaveEmbeddingSettingsResult>>
  onSettingsChanged: (listener: (payload: SettingsChangedPayload) => void) => (() => void)

  recordRendererLog: (input: RendererLogInput) => void
  createDiagnosticBundle: (input?: DiagnosticBundleInput) => Promise<IpcResponse<DiagnosticBundleResult>>

  listSkills: () => Promise<IpcResponse<SkillListResult>>
  getSkill: (input: SkillSlugInput) => Promise<IpcResponse<SkillResult>>
  createSkill: (input: CreateSkillInput) => Promise<IpcResponse<SkillResult>>
  updateSkill: (input: UpdateSkillInput) => Promise<IpcResponse<SkillResult>>
  toggleSkill: (input: ToggleSkillInput) => Promise<IpcResponse<SkillResult>>
  deleteSkill: (input: SkillSlugInput) => Promise<IpcResponse<{ success: boolean; slug: string }>>
  importSkillZip: (input?: ImportSkillZipInput) => Promise<IpcResponse<SkillImportResult>>
  importSkillFromGithub: (input: ImportSkillFromGithubInput) => Promise<IpcResponse<SkillImportResult>>
  onSkillsChanged: (listener: (payload: SkillsChangedPayload) => void) => (() => void)

  listChatSessions: () => Promise<IpcResponse<ListChatSessionsResult>>
  createChatSession: (input?: CreateChatSessionInput) => Promise<IpcResponse<CreateChatSessionResult>>
  renameChatSession: (input: RenameChatSessionInput) => Promise<IpcResponse<RenameChatSessionResult>>
  deleteChatSession: (input: DeleteChatSessionInput) => Promise<IpcResponse<DeleteChatSessionResult>>
  listChatMessages: (input: ListChatMessagesInput) => Promise<IpcResponse<ListChatMessagesResult>>
  startChatStream: (input: StartChatStreamInput) => Promise<IpcResponse<StartChatStreamResult>>
  cancelChatStream: (input: CancelChatStreamInput) => Promise<IpcResponse<CancelChatStreamResult>>
  approveChatToolCall: (input: ChatToolApprovalDecisionInput) => Promise<IpcResponse<ChatToolApprovalDecisionResult>>
  rejectChatToolCall: (input: ChatToolApprovalDecisionInput) => Promise<IpcResponse<ChatToolApprovalDecisionResult>>
  onChatStreamEvent: (listener: (payload: ChatStreamEvent) => void) => (() => void)

  startAgentJob: (input: StartAgentJobInput) => Promise<IpcResponse<AgentJobResult>>
  getAgentJob: (jobId: string) => Promise<IpcResponse<AgentJobResult>>
  listAgentJobs: (input?: ListAgentJobsInput) => Promise<IpcResponse<AgentJobListResult>>
  cancelAgentJob: (jobId: string) => Promise<IpcResponse<CancelAgentJobResult>>
  queryAgent: (input: AgentQueryRequest) => Promise<IpcResponse<AgentQueryResponseResult>>
  queryAgentStream: (input: StartAgentQueryStreamInput) => Promise<IpcResponse<AgentQueryStreamStartResult>>
  cancelAgentQueryStream: (streamId: string) => Promise<IpcResponse<CancelAgentQueryStreamResult>>
  rebuildAgentIndex: () => Promise<IpcResponse<AgentJobResult>>
  runAgentLint: () => Promise<IpcResponse<AgentJobResult>>
  getAgentRuntimeStatus: () => Promise<IpcResponse<AgentRuntimeStatusListResult>>
  onAgentRuntimeStatusChanged: (listener: (payload: AgentRuntimeStatusChangedPayload) => void) => (() => void)
  onAgentTaskStatusChanged: (listener: (payload: AgentTaskStatusChangedPayload) => void) => (() => void)
  onAgentTaskLogAppended: (listener: (payload: AgentTaskLogAppendedPayload) => void) => (() => void)
  onAgentScheduledTaskFired: (listener: (payload: AgentScheduledTaskFiredPayload) => void) => (() => void)
  onAgentQueryStreamEvent: (listener: (payload: AgentStreamEvent) => void) => (() => void)

  getRuntimeStatus: () => Promise<IpcResponse<RuntimeStatusListResult>>
  detectRuntime: (runtimeId: string) => Promise<IpcResponse<RuntimeDetectSingleResult>>
  healthCheckRuntime: (runtimeId: string) => Promise<IpcResponse<RuntimeHealthSingleResult>>
  provisionRuntime: (input: RuntimeProvisionInput) => Promise<IpcResponse<RuntimeProvisionSingleResult>>
  onRuntimeStatusChanged: (listener: (payload: RuntimeStatusChangedPayload) => void) => (() => void)
  getRuntimeProvisionProgress: () => Promise<IpcResponse<RuntimeProvisionProgressResult>>
  onRuntimeProvisionProgressChanged: (listener: (payload: RuntimeProvisionProgressChangedPayload) => void) => (() => void)
  getPythonSandbox: () => Promise<IpcResponse<PythonSandboxSnapshotResult>>
  previewPythonSandboxInstall: (packages: string[], allowNetwork: boolean) => Promise<IpcResponse<PythonSandboxInstallPreviewResult>>
  applyPythonSandboxMutation: (input: PythonSandboxMutationInput) => Promise<IpcResponse<PythonSandboxSnapshotResult>>
  clearPythonSandboxStorage: (input: PythonSandboxClearInput) => Promise<IpcResponse<PythonSandboxSnapshotResult>>
  resetPythonSandbox: () => Promise<IpcResponse<PythonSandboxSnapshotResult>>
  onPythonSandboxChanged: (listener: (payload: PythonSandboxChangedPayload) => void) => (() => void)

  // AI Edit API
  startAiEdit: (input: AiEditRequest) => Promise<IpcResponse<StartAiEditResult>>
  cancelAiEdit: (streamId: string) => Promise<IpcResponse<CancelAiEditResult>>
  respondAiEditClarify: (response: AiEditClarifyResponse) => Promise<IpcResponse<{ ok: boolean }>>
  respondAiEditPlanReview: (response: AiEditPlanReviewResponse) => Promise<IpcResponse<{ ok: boolean }>>
  onAiEditStreamEvent: (listener: (payload: AiEditStreamEvent) => void) => (() => void)
}
