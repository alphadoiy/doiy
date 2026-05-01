import type { IpcMain } from 'electron'
import { IPC_CHANNELS } from '../channels'
import { fail, ok } from '../response'
import {
  getAllFolders,
  getAllFoldersWithStats,
  getFolderTree,
  createFolder,
  renameFolder,
  deleteFolder,
  moveFolder,
  getDocumentsByFolder,
  getDocumentsByNoteId,
  getDocumentById,
  readDocumentContent,
  openFileDialogAndUpload,
  uploadDocuments,
  deleteDocument,
  moveDocument,
  renameDocument,
  createDocumentFromText,
  createDocumentFromNote,
  createDocumentFromWebLink,
  openWebDocument,
  prepareTwitterImport,
  type Folder,
  type FolderWithChildren,
  type Document
} from '../../services/knowledge'
import { getRetrievalRepository, scheduleDocumentIngest } from '../../services/retrieval'
import {
  getWikiStatusRepository,
  listWikiPages,
  readWikiPage,
  scheduleWikiCleanupForSource,
  scheduleWikiCompileForSource,
  writeWikiPage,
} from '../../services/wiki'
import { getLogger } from '../../services/logging/LoggerService'
import {
  KNOWLEDGE_WIKI_SPECIAL_FOLDER_ID,
  type DocumentIndexStatus,
  type DocumentWikiStatus,
  type WikiFileEntry,
} from '@/shared/ipc'

// ── Payload Types ─────────────────────────────────────────────────────────────

interface CreateFolderPayload {
  name: string
  parentId?: string | null
}

interface RenameFolderPayload {
  folderId: string
  newName: string
}

interface DeleteFolderPayload {
  folderId: string
}

interface MoveFolderPayload {
  folderId: string
  newParentId: string | null
}

interface ListDocumentsPayload {
  folderId: string
}

interface ListDocumentsForNotePayload {
  noteId: string
}

interface UploadDocumentsPayload {
  folderId: string
}

interface UploadFromPathsPayload {
  filePaths: string[]
  folderId: string
}

interface DeleteDocumentPayload {
  documentId: string
}

interface MoveDocumentPayload {
  documentId: string
  newFolderId: string
}

interface RenameDocumentPayload {
  documentId: string
  newName: string
}

interface ReadDocumentContentPayload {
  documentId: string
}

interface CreateDocumentFromNotePayload {
  noteId: string
  folderId: string
}

interface CreateDocumentFromTextPayload {
  folderId: string
  originalName: string
  content: string
}

interface CreateDocumentFromWebLinkPayload {
  folderId: string
  url: string
}

interface PrepareTwitterImportPayload {
  url: string
}

interface OpenWebDocumentPayload {
  documentId: string
}

interface GetDocumentIndexStatusPayload {
  documentId: string
}

interface GetDocumentWikiStatusPayload {
  documentId: string
}

interface RetryDocumentPayload {
  documentId: string
}

interface ReadWikiFilePayload {
  slug: string
}

interface SaveWikiFilePayload {
  slug: string
  content: string
}

const SPECIAL_WIKI_FOLDER: Folder = {
  id: KNOWLEDGE_WIKI_SPECIAL_FOLDER_ID,
  name: 'Wiki 关键文件',
  parentId: null,
  createdAt: 0,
  updatedAt: 0,
  itemCount: 0,
  kind: 'wiki-special',
  isProtected: true,
}

function isProtectedFolder(folderId: string): boolean {
  return folderId === KNOWLEDGE_WIKI_SPECIAL_FOLDER_ID
}

function toWikiFileEntryList(): WikiFileEntry[] {
  return listWikiPages()
    .filter((page) => page.slug !== 'log')
    .map((page) => ({
      slug: page.slug,
      title: page.title,
      updatedAt: page.updatedAt,
    }))
    .sort((a, b) => {
      if (a.slug === 'index') return -1
      if (b.slug === 'index') return 1
      return b.updatedAt - a.updatedAt
    })
}

function failProtectedFolderMutation() {
  return fail('FOLDER_PROTECTED', 'Wiki 特殊目录受保护，不能修改或删除。')
}

function buildDocumentListResult(documents: Document[]): {
  documents: Document[]
  indexStatusByDocumentId: Record<string, DocumentIndexStatus | null>
  wikiStatusByDocumentId: Record<string, DocumentWikiStatus | null>
} {
  const ids = documents.map((d) => d.id)
  return {
    documents,
    indexStatusByDocumentId: getRetrievalRepository().getIndexStatusesForDocumentIds(ids),
    wikiStatusByDocumentId: getWikiStatusRepository().getStatusesByDocumentIds(ids),
  }
}

// ── Handler Registration ──────────────────────────────────────────────────────

export function registerKnowledgeHandlers(ipcMain: IpcMain): void {
  const logger = getLogger('ipc.knowledge')

  const scheduleWikiCleanupAsync = (documentId: string, sourceName: string, trigger: string): void => {
    void scheduleWikiCleanupForSource(documentId, sourceName, trigger).catch((error) => {
      const message = error instanceof Error ? error.message : String(error)
      logger.warn({ documentId, sourceName, trigger, message }, 'failed to schedule wiki cleanup')
    })
  }
  // ── Folder Handlers ──

  ipcMain.handle(IPC_CHANNELS.knowledgeListFolders, () => {
    try {
      const tree: FolderWithChildren[] = [
        {
          ...SPECIAL_WIKI_FOLDER,
          children: [],
        },
        ...getFolderTree(),
      ]
      const flat = [
        {
          ...SPECIAL_WIKI_FOLDER,
          itemCount: toWikiFileEntryList().length,
        },
        ...getAllFoldersWithStats(),
      ]
      return ok({ tree, flat })
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Unknown error'
      return fail('LIST_FOLDERS_FAILED', msg)
    }
  })

  ipcMain.handle(
    IPC_CHANNELS.knowledgeCreateFolder,
    (_event, payload?: CreateFolderPayload) => {
      if (!payload?.name || typeof payload.name !== 'string') {
        return fail('INVALID_PAYLOAD', 'Folder name is required.')
      }

      if (payload.parentId && isProtectedFolder(payload.parentId)) {
        return failProtectedFolderMutation()
      }

      try {
        const folder = createFolder(payload.name, payload.parentId ?? null)
        return ok({ folder })
      } catch (error) {
        const msg = error instanceof Error ? error.message : 'Unknown error'
        return fail('CREATE_FOLDER_FAILED', msg)
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.knowledgeRenameFolder,
    (_event, payload?: RenameFolderPayload) => {
      if (!payload?.folderId || !payload?.newName) {
        return fail('INVALID_PAYLOAD', 'Folder ID and new name are required.')
      }

      if (isProtectedFolder(payload.folderId)) {
        return failProtectedFolderMutation()
      }

      try {
        const folder = renameFolder(payload.folderId, payload.newName)
        return ok({ folder })
      } catch (error) {
        const msg = error instanceof Error ? error.message : 'Unknown error'
        return fail('RENAME_FOLDER_FAILED', msg)
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.knowledgeDeleteFolder,
    (_event, payload?: DeleteFolderPayload) => {
      if (!payload?.folderId) {
        return fail('INVALID_PAYLOAD', 'Folder ID is required.')
      }

      if (isProtectedFolder(payload.folderId)) {
        return failProtectedFolderMutation()
      }

      try {
        const success = deleteFolder(payload.folderId)
        return ok({ success, folderId: payload.folderId })
      } catch (error) {
        const msg = error instanceof Error ? error.message : 'Unknown error'
        return fail('DELETE_FOLDER_FAILED', msg)
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.knowledgeMoveFolder,
    (_event, payload?: MoveFolderPayload) => {
      if (!payload?.folderId) {
        return fail('INVALID_PAYLOAD', 'Folder ID is required.')
      }

      if (isProtectedFolder(payload.folderId) || (payload.newParentId && isProtectedFolder(payload.newParentId))) {
        return failProtectedFolderMutation()
      }

      try {
        const folder = moveFolder(payload.folderId, payload.newParentId)
        return ok({ folder })
      } catch (error) {
        const msg = error instanceof Error ? error.message : 'Unknown error'
        return fail('MOVE_FOLDER_FAILED', msg)
      }
    }
  )

  // ── Wiki File Handlers ──

  ipcMain.handle(IPC_CHANNELS.knowledgeListWikiFiles, () => {
    try {
      const files = toWikiFileEntryList()
      return ok({ files })
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Unknown error'
      return fail('LIST_WIKI_FILES_FAILED', msg)
    }
  })

  ipcMain.handle(
    IPC_CHANNELS.knowledgeReadWikiFile,
    (_event, payload?: ReadWikiFilePayload) => {
      if (!payload?.slug || typeof payload.slug !== 'string') {
        return fail('INVALID_PAYLOAD', 'Wiki slug is required.')
      }

      try {
        const page = readWikiPage(payload.slug)
        if (!page) {
          return fail('WIKI_FILE_NOT_FOUND', `Wiki file not found: ${payload.slug}`)
        }

        return ok({
          file: {
            slug: page.slug,
            title: page.title,
            updatedAt: page.updatedAt,
          },
          content: page.content,
        })
      } catch (error) {
        const msg = error instanceof Error ? error.message : 'Unknown error'
        return fail('READ_WIKI_FILE_FAILED', msg)
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.knowledgeSaveWikiFile,
    (_event, payload?: SaveWikiFilePayload) => {
      if (!payload?.slug || typeof payload.slug !== 'string') {
        return fail('INVALID_PAYLOAD', 'Wiki slug is required.')
      }
      if (typeof payload.content !== 'string') {
        return fail('INVALID_PAYLOAD', 'Wiki content is required.')
      }

      try {
        const page = writeWikiPage(payload.slug, payload.content)
        return ok({
          file: {
            slug: page.slug,
            title: page.title,
            updatedAt: page.updatedAt,
          },
        })
      } catch (error) {
        const msg = error instanceof Error ? error.message : 'Unknown error'
        return fail('SAVE_WIKI_FILE_FAILED', msg)
      }
    }
  )

  // ── Document Handlers ──

  ipcMain.handle(
    IPC_CHANNELS.knowledgeListDocuments,
    (_event, payload?: ListDocumentsPayload) => {
      if (!payload?.folderId) {
        return fail('INVALID_PAYLOAD', 'Folder ID is required.')
      }

      if (isProtectedFolder(payload.folderId)) {
        return ok({ documents: [], indexStatusByDocumentId: {}, wikiStatusByDocumentId: {} })
      }

      try {
        const documents = getDocumentsByFolder(payload.folderId)
        return ok(buildDocumentListResult(documents))
      } catch (error) {
        const msg = error instanceof Error ? error.message : 'Unknown error'
        return fail('LIST_DOCUMENTS_FAILED', msg)
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.knowledgeListDocumentsForNote,
    (_event, payload?: ListDocumentsForNotePayload) => {
      if (!payload?.noteId || typeof payload.noteId !== 'string') {
        return fail('INVALID_PAYLOAD', 'Note ID is required.')
      }

      try {
        const documents = getDocumentsByNoteId(payload.noteId)
        return ok(buildDocumentListResult(documents))
      } catch (error) {
        const msg = error instanceof Error ? error.message : 'Unknown error'
        return fail('LIST_DOCUMENTS_FOR_NOTE_FAILED', msg)
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.knowledgeUploadDocuments,
    async (_event, payload?: UploadDocumentsPayload) => {
      if (!payload?.folderId) {
        return fail('INVALID_PAYLOAD', 'Folder ID is required.')
      }

      if (isProtectedFolder(payload.folderId)) {
        return failProtectedFolderMutation()
      }

      try {
        const documents = await openFileDialogAndUpload(payload.folderId)
        logger.info({
          folderId: payload.folderId,
          documentCount: documents.length,
          documentIds: documents.map((document) => document.id),
        }, 'documents uploaded, scheduling ingest')
        await Promise.all(documents.map((document) => scheduleDocumentIngest(document.id, 'upload')))
        return ok({ documents })
      } catch (error) {
        const msg = error instanceof Error ? error.message : 'Unknown error'
        logger.error({ folderId: payload.folderId, message: msg }, 'knowledge upload failed')
        return fail('UPLOAD_DOCUMENTS_FAILED', msg)
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.knowledgeUploadFromPaths,
    async (_event, payload?: UploadFromPathsPayload) => {
      if (!payload?.filePaths || !Array.isArray(payload.filePaths)) {
        return fail('INVALID_PAYLOAD', 'File paths array is required.')
      }
      if (!payload?.folderId) {
        return fail('INVALID_PAYLOAD', 'Folder ID is required.')
      }

      if (isProtectedFolder(payload.folderId)) {
        return failProtectedFolderMutation()
      }

      try {
        const documents = uploadDocuments(payload.filePaths, payload.folderId)
        logger.info({
          folderId: payload.folderId,
          filePathCount: payload.filePaths.length,
          documentCount: documents.length,
          documentIds: documents.map((document) => document.id),
        }, 'documents uploaded from paths, scheduling ingest')
        await Promise.all(documents.map((document) => scheduleDocumentIngest(document.id, 'upload')))
        return ok({ documents })
      } catch (error) {
        const msg = error instanceof Error ? error.message : 'Unknown error'
        logger.error({ folderId: payload.folderId, message: msg }, 'knowledge upload from paths failed')
        return fail('UPLOAD_FROM_PATHS_FAILED', msg)
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.knowledgeDeleteDocument,
    (_event, payload?: DeleteDocumentPayload) => {
      if (!payload?.documentId) {
        return fail('INVALID_PAYLOAD', 'Document ID is required.')
      }

      try {
        const document = getDocumentById(payload.documentId)
        const wikiStatus = getWikiStatusRepository().getStatus(payload.documentId)
        const success = deleteDocument(payload.documentId)
        getRetrievalRepository().deleteDocumentArtifacts(payload.documentId)
        getWikiStatusRepository().deleteStatus(payload.documentId)
        if (success && wikiStatus?.status === 'succeeded') {
          scheduleWikiCleanupAsync(payload.documentId, document?.originalName ?? payload.documentId, 'delete')
        }
        return ok({ success, documentId: payload.documentId })
      } catch (error) {
        const msg = error instanceof Error ? error.message : 'Unknown error'
        return fail('DELETE_DOCUMENT_FAILED', msg)
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.knowledgeMoveDocument,
    (_event, payload?: MoveDocumentPayload) => {
      if (!payload?.documentId || !payload?.newFolderId) {
        return fail('INVALID_PAYLOAD', 'Document ID and new folder ID are required.')
      }

      if (isProtectedFolder(payload.newFolderId)) {
        return failProtectedFolderMutation()
      }

      try {
        const document = moveDocument(payload.documentId, payload.newFolderId)
        return ok({ document })
      } catch (error) {
        const msg = error instanceof Error ? error.message : 'Unknown error'
        return fail('MOVE_DOCUMENT_FAILED', msg)
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.knowledgeRenameDocument,
    (_event, payload?: RenameDocumentPayload) => {
      if (!payload?.documentId || !payload?.newName) {
        return fail('INVALID_PAYLOAD', 'Document ID and new name are required.')
      }

      try {
        const document = renameDocument(payload.documentId, payload.newName)
        return ok({ document })
      } catch (error) {
        const msg = error instanceof Error ? error.message : 'Unknown error'
        return fail('RENAME_DOCUMENT_FAILED', msg)
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.knowledgeReadDocumentContent,
    (_event, payload?: ReadDocumentContentPayload) => {
      if (!payload?.documentId) {
        return fail('INVALID_PAYLOAD', 'Document ID is required.')
      }

      try {
        const doc = getDocumentById(payload.documentId)
        if (!doc) {
          return fail('DOCUMENT_NOT_FOUND', `Document not found: ${payload.documentId}`)
        }

        const { content, mimeType } = readDocumentContent(payload.documentId)
        return ok({ content, mimeType, document: doc })
      } catch (error) {
        const msg = error instanceof Error ? error.message : 'Unknown error'
        return fail('READ_DOCUMENT_CONTENT_FAILED', msg)
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.knowledgeCreateDocumentFromText,
    async (_event, payload?: CreateDocumentFromTextPayload) => {
      if (!payload?.folderId) {
        return fail('INVALID_PAYLOAD', 'Folder ID is required.')
      }
      if (!payload?.originalName || typeof payload.originalName !== 'string') {
        return fail('INVALID_PAYLOAD', 'Original name is required.')
      }
      if (typeof payload.content !== 'string') {
        return fail('INVALID_PAYLOAD', 'Content is required.')
      }

      if (isProtectedFolder(payload.folderId)) {
        return failProtectedFolderMutation()
      }

      try {
        const document = createDocumentFromText(payload.folderId, payload.originalName, payload.content)
        await scheduleDocumentIngest(document.id, 'create')
        return ok({ document })
      } catch (error) {
        const msg = error instanceof Error ? error.message : 'Unknown error'
        return fail('CREATE_DOCUMENT_FROM_TEXT_FAILED', msg)
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.knowledgeCreateDocumentFromNote,
    async (_event, payload?: CreateDocumentFromNotePayload) => {
      if (!payload?.noteId) {
        return fail('INVALID_PAYLOAD', 'Note ID is required.')
      }
      if (!payload?.folderId) {
        return fail('INVALID_PAYLOAD', 'Folder ID is required.')
      }

      if (isProtectedFolder(payload.folderId)) {
        return failProtectedFolderMutation()
      }

      try {
        const document = createDocumentFromNote(payload.noteId, payload.folderId)
        await scheduleDocumentIngest(document.id, 'create')
        return ok({ document })
      } catch (error) {
        const msg = error instanceof Error ? error.message : 'Unknown error'
        return fail('CREATE_DOCUMENT_FROM_NOTE_FAILED', msg)
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.knowledgeCreateDocumentFromWebLink,
    async (_event, payload?: CreateDocumentFromWebLinkPayload) => {
      if (!payload?.folderId) {
        return fail('INVALID_PAYLOAD', 'Folder ID is required.')
      }
      if (!payload?.url || typeof payload.url !== 'string') {
        return fail('INVALID_PAYLOAD', 'URL is required.')
      }

      if (isProtectedFolder(payload.folderId)) {
        return failProtectedFolderMutation()
      }

      try {
        const parsed = new URL(payload.url)
        const document = createDocumentFromWebLink(payload.folderId, parsed.toString())

        // Web ingestion can involve live network fetches; do not block
        // the create-link IPC response on indexing completion.
        void scheduleDocumentIngest(document.id, 'create').catch((error) => {
          const message = error instanceof Error ? error.message : String(error)
          logger.error({
            documentId: document.id,
            folderId: payload.folderId,
            url: parsed.toString(),
            message,
          }, 'failed to schedule async web ingest')
        })

        return ok({ document })
      } catch (error) {
        const msg = error instanceof Error ? error.message : 'Unknown error'
        return fail('CREATE_DOCUMENT_FROM_WEB_LINK_FAILED', msg)
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.knowledgeOpenWebDocument,
    (_event, payload?: OpenWebDocumentPayload) => {
      if (!payload?.documentId) {
        return fail('INVALID_PAYLOAD', 'Document ID is required.')
      }

      try {
        const result = openWebDocument(payload.documentId)
        return ok(result)
      } catch (error) {
        const msg = error instanceof Error ? error.message : 'Unknown error'
        return fail('OPEN_WEB_DOCUMENT_FAILED', msg)
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.knowledgePrepareTwitterImport,
    (_event, payload?: PrepareTwitterImportPayload) => {
      if (!payload?.url || typeof payload.url !== 'string') {
        return fail('INVALID_PAYLOAD', 'URL is required.')
      }

      try {
        const result = prepareTwitterImport(payload.url)
        return ok(result)
      } catch (error) {
        const msg = error instanceof Error ? error.message : 'Unknown error'
        return fail('PREPARE_TWITTER_IMPORT_FAILED', msg)
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.knowledgeGetDocumentIndexStatus,
    (_event, payload?: GetDocumentIndexStatusPayload) => {
      if (!payload?.documentId) {
        return fail('INVALID_PAYLOAD', 'Document ID is required.')
      }

      try {
        const status = getRetrievalRepository().getIndexStatus(payload.documentId)
        return ok({ status })
      } catch (error) {
        const msg = error instanceof Error ? error.message : 'Unknown error'
        return fail('GET_DOCUMENT_INDEX_STATUS_FAILED', msg)
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.knowledgeGetDocumentWikiStatus,
    (_event, payload?: GetDocumentWikiStatusPayload) => {
      if (!payload?.documentId) {
        return fail('INVALID_PAYLOAD', 'Document ID is required.')
      }

      try {
        const status = getWikiStatusRepository().getStatus(payload.documentId)
        return ok({ status })
      } catch (error) {
        const msg = error instanceof Error ? error.message : 'Unknown error'
        return fail('GET_DOCUMENT_WIKI_STATUS_FAILED', msg)
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.knowledgeRetryWikiCompile,
    async (_event, payload?: RetryDocumentPayload) => {
      if (!payload?.documentId) {
        return fail('INVALID_PAYLOAD', 'Document ID is required.')
      }

      try {
        const doc = getDocumentById(payload.documentId)
        if (!doc) {
          return fail('DOCUMENT_NOT_FOUND', 'Document not found.')
        }
        await scheduleWikiCompileForSource(payload.documentId, 'manual')
        return ok({ ok: true as const })
      } catch (error) {
        const msg = error instanceof Error ? error.message : 'Unknown error'
        return fail('RETRY_WIKI_COMPILE_FAILED', msg)
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.knowledgeRetryDocumentIngest,
    async (_event, payload?: RetryDocumentPayload) => {
      if (!payload?.documentId) {
        return fail('INVALID_PAYLOAD', 'Document ID is required.')
      }

      try {
        const doc = getDocumentById(payload.documentId)
        if (!doc) {
          return fail('DOCUMENT_NOT_FOUND', 'Document not found.')
        }
        await scheduleDocumentIngest(payload.documentId, 'manual')
        return ok({ ok: true as const })
      } catch (error) {
        const msg = error instanceof Error ? error.message : 'Unknown error'
        return fail('RETRY_DOCUMENT_INGEST_FAILED', msg)
      }
    }
  )
}
