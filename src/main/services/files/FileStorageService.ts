import path from 'node:path'
import fs from 'node:fs'
import { v4 as uuidv4 } from 'uuid'
import type { App } from 'electron'

const FILES_DIR = 'files'

let filesPath: string | null = null

/**
 * Initialize the file storage directory.
 * Should be called once during app startup.
 */
export function initFileStorage(app: App): string {
  if (filesPath) return filesPath

  filesPath = path.join(app.getPath('userData'), FILES_DIR)
  fs.mkdirSync(filesPath, { recursive: true })

  return filesPath
}

/**
 * Get the files directory path. Throws if not initialized.
 */
export function getFilesPath(): string {
  if (!filesPath) {
    throw new Error('File storage not initialized. Call initFileStorage() first.')
  }
  return filesPath
}

/**
 * Supported file types for upload.
 */
export type SupportedFileType = 'pdf' | 'md' | 'note' | 'web'

/**
 * Detect file type from extension.
 */
export function detectFileType(filename: string): SupportedFileType | null {
  const ext = path.extname(filename).toLowerCase()
  switch (ext) {
    case '.pdf':
      return 'pdf'
    case '.md':
    case '.markdown':
      return 'md'
    default:
      return null
  }
}

/**
 * Check if a file type is supported.
 */
export function isSupportedFile(filename: string): boolean {
  return detectFileType(filename) !== null
}

/**
 * Generate a unique storage filename.
 */
export function generateStorageName(fileType: SupportedFileType): string {
  const ext = fileType === 'pdf' ? '.pdf' : '.md'
  return `${uuidv4()}${ext}`
}

/**
 * Result of a file copy operation.
 */
export interface FileCopyResult {
  storagePath: string
  fileSize: number
  fileType: SupportedFileType
}

/**
 * Copy a file from source path to storage directory.
 * Returns the relative storage path and file metadata.
 */
export function copyFileToStorage(sourcePath: string): FileCopyResult {
  const basePath = getFilesPath()
  const originalName = path.basename(sourcePath)
  const fileType = detectFileType(originalName)

  if (!fileType) {
    throw new Error(`Unsupported file type: ${originalName}`)
  }

  const storageName = generateStorageName(fileType)
  const destPath = path.join(basePath, storageName)

  fs.copyFileSync(sourcePath, destPath)

  const stats = fs.statSync(destPath)

  return {
    storagePath: storageName,
    fileSize: stats.size,
    fileType
  }
}

/**
 * Delete a file from storage.
 */
export function deleteFileFromStorage(storagePath: string): boolean {
  const basePath = getFilesPath()
  const fullPath = path.join(basePath, storagePath)

  try {
    if (fs.existsSync(fullPath)) {
      fs.unlinkSync(fullPath)
      return true
    }
    return false
  } catch {
    return false
  }
}

/**
 * Get the full path to a stored file.
 */
export function getFullFilePath(storagePath: string): string {
  return path.join(getFilesPath(), storagePath)
}

/**
 * Check if a file exists in storage.
 */
export function fileExistsInStorage(storagePath: string): boolean {
  return fs.existsSync(getFullFilePath(storagePath))
}
