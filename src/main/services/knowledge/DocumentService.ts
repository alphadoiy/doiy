import { v4 as uuidv4 } from 'uuid'
import { dialog } from 'electron'
import * as fs from 'fs'
import { getDatabase } from '../database'
import {
  copyFileToStorage,
  deleteFileFromStorage,
  getFullFilePath,
} from '../files'
import type { Document, SupportedFileType, TwitterImportPrepareResult, OpenWebDocumentResult } from '@/shared/ipc'
import { getFolderById } from './FolderService'
import { addToQueue as addThumbnailToQueue, deleteThumbnail } from '../thumbnail'
import { getNote } from '../notes'

export type { Document } from '@/shared/ipc'

interface DocumentRow {
  id: string
  original_name: string
  file_type: string
  file_size: number
  storage_path: string
  folder_id: string
  created_at: number
  updated_at: number
  thumbnail_path?: string | null
  thumbnail_status?: string
}

// ── Queries ───────────────────────────────────────────────────────────────────

function isTwitterUrl(rawUrl: string): boolean {
  try {
    const { hostname } = new URL(rawUrl)
    const host = hostname.toLowerCase()
    return host === 'twitter.com' || host === 'www.twitter.com' || host === 'x.com' || host === 'www.x.com'
  } catch {
    return false
  }
}

function sanitizeFileName(input: string): string {
  const trimmed = input.trim()
  if (!trimmed) return '网页内容'
  return trimmed.replace(/[\\/:*?"<>|]+/g, '_')
}

function makeWebDocumentNameFromUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl)
    const host = parsed.hostname.replace(/^www\./, '')
    const pathname = parsed.pathname && parsed.pathname !== '/' ? parsed.pathname : ''
    const base = `${host}${pathname}`.replace(/\/+/g, '_')
    const name = sanitizeFileName(base || '网页内容')
    return name.endsWith('.md') ? name : `${name}.md`
  } catch {
    return '网页内容.md'
  }
}

function extractFirstAbsoluteUrl(content: string): string | null {
  const match = content.match(/https?:\/\/[^\s)]+/)
  return match?.[0] ?? null
}

function extractWebDocumentUrl(document: Document): string {
  const filePath = getDocumentFilePath(document)
  const content = fs.readFileSync(filePath, 'utf-8')
  const rawUrl = extractFirstAbsoluteUrl(content)
  if (!rawUrl) {
    throw new Error('WEB_DOCUMENT_URL_NOT_FOUND')
  }

  try {
    return new URL(rawUrl).toString()
  } catch {
    throw new Error('WEB_DOCUMENT_URL_INVALID')
  }
}

export function prepareTwitterImport(_url: string): TwitterImportPrepareResult {
  return {
    supported: false,
    reason: 'NOT_IMPLEMENTED'
  }
}

function rowToDocument(row: DocumentRow): Document {
  return {
    id: row.id,
    originalName: row.original_name,
    fileType: row.file_type as SupportedFileType,
    fileSize: row.file_size,
    storagePath: row.storage_path,
    folderId: row.folder_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    thumbnailPath: row.thumbnail_path,
    thumbnailStatus: row.thumbnail_status as any
  }
}

export function getDocumentsByFolder(folderId: string): Document[] {
  const db = getDatabase()
  const rows = db
    .prepare('SELECT * FROM documents WHERE folder_id = ? ORDER BY created_at DESC')
    .all(folderId) as DocumentRow[]
  return rows.map(rowToDocument)
}

/**
 * Get a document by ID.
 */
export function getDocumentById(id: string): Document | null {
  const db = getDatabase()
  const row = db.prepare('SELECT * FROM documents WHERE id = ?').get(id) as DocumentRow | undefined
  return row ? rowToDocument(row) : null
}

/**
 * Get all documents.
 */
export function getAllDocuments(): Document[] {
  const db = getDatabase()
  const rows = db
    .prepare('SELECT * FROM documents ORDER BY created_at DESC')
    .all() as DocumentRow[]
  return rows.map(rowToDocument)
}

export function getDocumentsByNoteId(noteId: string): Document[] {
  const db = getDatabase()
  const rows = db
    .prepare(`SELECT * FROM documents WHERE file_type = 'note' AND storage_path = ? ORDER BY created_at DESC`)
    .all(noteId) as DocumentRow[]
  return rows.map(rowToDocument)
}

/**
 * Get the full path to a document's file.
 */
export function getDocumentFilePath(doc: Document): string {
  return getFullFilePath(doc.storagePath)
}

/**
 * MIME type mapping for supported file types.
 */
const MIME_TYPES: Record<SupportedFileType, string> = {
  pdf: 'application/pdf',
  md: 'text/markdown',
  note: 'application/x-doiy-note',
  web: 'text/markdown'
}

/**
 * Read document content by ID.
 * Returns ArrayBuffer for binary files (PDF), string for text/note files.
 * For 'note' type, content is read directly from the notes DB (storage_path = noteId).
 */
export function readDocumentContent(id: string): { content: ArrayBuffer | string; mimeType: string } {
  const doc = getDocumentById(id)
  if (!doc) {
    throw new Error(`Document not found: ${id}`)
  }

  const mimeType = MIME_TYPES[doc.fileType]

  if (doc.fileType === 'note') {
    const note = getNote(doc.storagePath)
    if (!note) {
      throw new Error(`Linked note not found: ${doc.storagePath}`)
    }
    return { content: note.content, mimeType }
  }

  const filePath = getDocumentFilePath(doc)

  if (doc.fileType === 'pdf') {
    const buffer = fs.readFileSync(filePath)
    return { content: buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength), mimeType }
  } else {
    const content = fs.readFileSync(filePath, 'utf-8')
    return { content, mimeType }
  }
}

// ── Mutations ─────────────────────────────────────────────────────────────────

/**
 * Upload a document from a file path.
 */
export function uploadDocument(sourcePath: string, folderId: string): Document {
  const db = getDatabase()

  // Verify folder exists
  const folder = getFolderById(folderId)
  if (!folder) {
    throw new Error(`Folder not found: ${folderId}`)
  }

  // Copy file to storage
  const { storagePath, fileSize, fileType } = copyFileToStorage(sourcePath)

  // Extract original filename
  const originalName = sourcePath.split('/').pop() || 'unknown'

  const id = uuidv4()
  const now = Date.now()

  db.prepare(`
    INSERT INTO documents (id, original_name, file_type, file_size, storage_path, folder_id, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(id, originalName, fileType, fileSize, storagePath, folderId, now, now)

  // Add to thumbnail generation queue (async, non-blocking)
  addThumbnailToQueue(id)

  return {
    id,
    originalName,
    fileType,
    fileSize,
    storagePath,
    folderId,
    createdAt: now,
    updatedAt: now,
    thumbnailPath: null,
    thumbnailStatus: 'pending'
  }
}

/**
 * Upload multiple documents.
 */
export function uploadDocuments(sourcePaths: string[], folderId: string): Document[] {
  return sourcePaths.map((path) => uploadDocument(path, folderId))
}

/**
 * Create a markdown document from raw text.
 */
export function createDocumentFromText(
  folderId: string,
  originalName: string,
  content: string
): Document {
  const db = getDatabase()

  const folder = getFolderById(folderId)
  if (!folder) {
    throw new Error(`Folder not found: ${folderId}`)
  }

  const id = uuidv4()
  const now = Date.now()
  const sanitizedBaseName = (originalName || '未命名笔记').trim().replace(/[\\/:*?"<>|]+/g, '_') || '未命名笔记'
  const finalOriginalName = sanitizedBaseName.endsWith('.md') ? sanitizedBaseName : `${sanitizedBaseName}.md`
  const storagePath = `${uuidv4()}.md`
  const fullPath = getFullFilePath(storagePath)

  fs.writeFileSync(fullPath, content, 'utf-8')
  const stats = fs.statSync(fullPath)

  db.prepare(`
    INSERT INTO documents (id, original_name, file_type, file_size, storage_path, folder_id, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(id, finalOriginalName, 'md', stats.size, storagePath, folderId, now, now)

  // Add to thumbnail generation queue (async, non-blocking)
  addThumbnailToQueue(id)

  return {
    id,
    originalName: finalOriginalName,
    fileType: 'md',
    fileSize: stats.size,
    storagePath,
    folderId,
    createdAt: now,
    updatedAt: now,
    thumbnailPath: null,
    thumbnailStatus: 'pending'
  }
}

/**
 * Delete a document (removes from database and storage).
 */
export function deleteDocument(id: string): boolean {
  const db = getDatabase()
  const doc = getDocumentById(id)

  if (!doc) {
    return false
  }

  // Delete from database first
  db.prepare('DELETE FROM documents WHERE id = ?').run(id)

  // Then delete from file storage
  deleteFileFromStorage(doc.storagePath)

  // Delete thumbnail if exists
  if (doc.thumbnailPath) {
    deleteThumbnail(doc.thumbnailPath)
  }

  return true
}

/**
 * Move a document to a different folder.
 */
export function moveDocument(id: string, newFolderId: string): Document {
  const db = getDatabase()
  const doc = getDocumentById(id)

  if (!doc) {
    throw new Error(`Document not found: ${id}`)
  }

  const folder = getFolderById(newFolderId)
  if (!folder) {
    throw new Error(`Target folder not found: ${newFolderId}`)
  }

  const now = Date.now()
  db.prepare('UPDATE documents SET folder_id = ?, updated_at = ? WHERE id = ?').run(
    newFolderId,
    now,
    id
  )

  return { ...doc, folderId: newFolderId, updatedAt: now }
}

/**
 * Rename a document.
 */
export function renameDocument(id: string, newName: string): Document {
  const db = getDatabase()
  const doc = getDocumentById(id)

  if (!doc) {
    throw new Error(`Document not found: ${id}`)
  }

  const now = Date.now()
  db.prepare('UPDATE documents SET original_name = ?, updated_at = ? WHERE id = ?').run(
    newName,
    now,
    id
  )

  return { ...doc, originalName: newName, updatedAt: now }
}

/**
 * Create a document record linked to an existing note.
 * No file is written to disk; storage_path stores the note ID as a reference.
 */
export function createDocumentFromNote(noteId: string, folderId: string): Document {
  const db = getDatabase()

  const folder = getFolderById(folderId)
  if (!folder) {
    throw new Error(`Folder not found: ${folderId}`)
  }

  const note = getNote(noteId)
  if (!note) {
    throw new Error(`Note not found: ${noteId}`)
  }

  const id = uuidv4()
  const now = Date.now()
  const originalName = (note.title || '未命名笔记').trim() || '未命名笔记'

  db.prepare(`
    INSERT INTO documents (id, original_name, file_type, file_size, storage_path, folder_id, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(id, originalName, 'note', note.content.length, noteId, folderId, now, now)

  addThumbnailToQueue(id)

  return {
    id,
    originalName,
    fileType: 'note',
    fileSize: note.content.length,
    storagePath: noteId,
    folderId,
    createdAt: now,
    updatedAt: now,
    thumbnailPath: null,
    thumbnailStatus: 'pending'
  }
}

export function createDocumentFromWebLink(folderId: string, url: string): Document {
  const db = getDatabase()

  const folder = getFolderById(folderId)
  if (!folder) {
    throw new Error(`Folder not found: ${folderId}`)
  }

  const normalizedUrl = new URL(url).toString()
  if (isTwitterUrl(normalizedUrl)) {
    const prepareResult = prepareTwitterImport(normalizedUrl)
    if (!prepareResult.supported) {
      throw new Error('TWITTER_IMPORT_NOT_IMPLEMENTED')
    }
  }

  const id = uuidv4()
  const now = Date.now()
  const originalName = makeWebDocumentNameFromUrl(normalizedUrl)
  const storagePath = `${uuidv4()}.md`
  const fullPath = getFullFilePath(storagePath)
  const content = `# 网页链接\n\n- 链接：${normalizedUrl}\n- 添加时间：${new Date(now).toLocaleString('zh-CN')}\n\n> 当前版本仅保存链接占位内容，后续会补充网页抓取与解析。\n`

  fs.writeFileSync(fullPath, content, 'utf-8')
  const stats = fs.statSync(fullPath)

  db.prepare(`
    INSERT INTO documents (id, original_name, file_type, file_size, storage_path, folder_id, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(id, originalName, 'web', stats.size, storagePath, folderId, now, now)

  addThumbnailToQueue(id)

  return {
    id,
    originalName,
    fileType: 'web',
    fileSize: stats.size,
    storagePath,
    folderId,
    createdAt: now,
    updatedAt: now,
    thumbnailPath: null,
    thumbnailStatus: 'pending'
  }
}

export function openWebDocument(documentId: string): OpenWebDocumentResult {
  const document = getDocumentById(documentId)
  if (!document) {
    throw new Error('DOCUMENT_NOT_FOUND')
  }
  if (document.fileType !== 'web') {
    throw new Error('DOCUMENT_IS_NOT_WEB')
  }

  const url = extractWebDocumentUrl(document)

  return {
    documentId,
    url
  }
}

// ── Dialog Integration ────────────────────────────────────────────────────────

/**
 * Open file dialog and upload selected files.
 */
export async function openFileDialogAndUpload(folderId: string): Promise<Document[]> {
  const result = await dialog.showOpenDialog({
    title: '选择要上传的文件',
    filters: [
      { name: '支持的文件', extensions: ['pdf', 'md', 'markdown'] },
      { name: 'PDF 文件', extensions: ['pdf'] },
      { name: 'Markdown 文件', extensions: ['md', 'markdown'] }
    ],
    properties: ['openFile', 'multiSelections']
  })

  if (result.canceled || result.filePaths.length === 0) {
    return []
  }

  return uploadDocuments(result.filePaths, folderId)
}
