import path from 'node:path'
import fs from 'node:fs'
import { pathToFileURL } from 'node:url'
import { createCanvas, DOMMatrix, ImageData, Path2D } from '@napi-rs/canvas'
import { BrowserWindow } from 'electron'
import type { App } from 'electron'
import { getDatabase } from '../database'
import { getFullFilePath, type SupportedFileType } from '../files'
import { IPC_CHANNELS } from '../../ipc/channels'

const THUMBNAILS_DIR = 'thumbnails'
const THUMBNAIL_SIZE = 300
const MAX_CONCURRENT = 2

let thumbnailsPath: string | null = null
let processingQueue: string[] = []
let isProcessing = false

export function initThumbnailService(app: App): string {
  if (thumbnailsPath) return thumbnailsPath
  thumbnailsPath = path.join(app.getPath('userData'), THUMBNAILS_DIR)
  fs.mkdirSync(thumbnailsPath, { recursive: true })
  return thumbnailsPath
}

function getThumbnailsPath(): string {
  if (!thumbnailsPath) {
    throw new Error('Thumbnail service not initialized')
  }
  return thumbnailsPath
}

export function addToQueue(documentId: string): void {
  if (processingQueue.includes(documentId)) return
  processingQueue.push(documentId)
  if (!isProcessing) {
    processQueue()
  }
}

async function processQueue(): Promise<void> {
  if (isProcessing || processingQueue.length === 0) return
  isProcessing = true
  const batch = processingQueue.splice(0, MAX_CONCURRENT)
  await Promise.allSettled(batch.map((id) => generateThumbnail(id)))
  isProcessing = false
  if (processingQueue.length > 0) {
    processQueue()
  }
}

export async function generateThumbnail(documentId: string): Promise<void> {
  const db = getDatabase()
  try {
    const doc = db.prepare('SELECT * FROM documents WHERE id = ?').get(documentId) as any
    if (!doc) throw new Error(`Document not found: ${documentId}`)

    db.prepare('UPDATE documents SET thumbnail_status = ? WHERE id = ?').run('generating', documentId)

    const sourcePath = getFullFilePath(doc.storage_path)
    const thumbnailPath = await generateThumbnailByType(sourcePath, doc.file_type as SupportedFileType, documentId)

    db.prepare('UPDATE documents SET thumbnail_path = ?, thumbnail_status = ? WHERE id = ?').run(thumbnailPath, 'ready', documentId)
    notifyThumbnailStatusChanged(documentId, doc.folder_id, 'ready')
    console.log(`[ThumbnailService] Generated thumbnail for ${documentId}`)
  } catch (error) {
    console.error(`[ThumbnailService] Failed to generate thumbnail for ${documentId}:`, error)
    db.prepare('UPDATE documents SET thumbnail_status = ? WHERE id = ?').run('failed', documentId)
    const doc = db.prepare('SELECT folder_id FROM documents WHERE id = ?').get(documentId) as
      | { folder_id: string }
      | undefined
    if (doc?.folder_id) {
      notifyThumbnailStatusChanged(documentId, doc.folder_id, 'failed')
    }
  }
}

function notifyThumbnailStatusChanged(
  documentId: string,
  folderId: string,
  status: 'ready' | 'failed'
): void {
  for (const window of BrowserWindow.getAllWindows()) {
    window.webContents.send(IPC_CHANNELS.thumbnailStatusChanged, {
      documentId,
      folderId,
      status
    })
  }
}

async function generateThumbnailByType(sourcePath: string, fileType: SupportedFileType, documentId: string): Promise<string> {
  const thumbnailName = `${documentId}.png`
  const thumbnailFullPath = path.join(getThumbnailsPath(), thumbnailName)

  if (fileType === 'pdf') {
    await generatePdfThumbnail(sourcePath, thumbnailFullPath)
  } else if (fileType === 'md') {
    await generateMdThumbnail(sourcePath, thumbnailFullPath)
  } else {
    throw new Error(`Unsupported file type: ${fileType}`)
  }

  return thumbnailName
}

async function generatePdfThumbnail(pdfPath: string, outputPath: string): Promise<void> {
  try {
    // pdfjs-dist 在 Node 环境下依赖这些 Web API，需由 canvas 提供 polyfill。
    const runtime = globalThis as typeof globalThis & {
      DOMMatrix?: typeof DOMMatrix
      ImageData?: typeof ImageData
      Path2D?: typeof Path2D
    }
    runtime.DOMMatrix ??= DOMMatrix
    runtime.ImageData ??= ImageData
    runtime.Path2D ??= Path2D

    // 动态导入以避免在主进程启动时加载 pdfjs-dist
    const pdfjsLib = await import('pdfjs-dist/legacy/build/pdf.mjs')
    
    const data = new Uint8Array(fs.readFileSync(pdfPath))
    const standardFontsPath = path.join(process.cwd(), 'node_modules/pdfjs-dist/standard_fonts')
    const standardFontDataUrl = fs.existsSync(standardFontsPath)
      ? `${pathToFileURL(standardFontsPath).href}/`
      : undefined
    const loadingTask = pdfjsLib.getDocument({
      data,
      disableWorker: true,
      useSystemFonts: true,
      ...(standardFontDataUrl ? { standardFontDataUrl } : {})
    })
    const pdfDoc = await loadingTask.promise
    const page = await pdfDoc.getPage(1)
    const viewport = page.getViewport({ scale: 1 })
    const scale = THUMBNAIL_SIZE / Math.max(viewport.width, viewport.height)
    const scaledViewport = page.getViewport({ scale })
    const canvas = createCanvas(scaledViewport.width, scaledViewport.height)
    const context = canvas.getContext('2d')

    await page.render({ canvasContext: context as any, viewport: scaledViewport }).promise
    const buffer = canvas.toBuffer('image/png')
    fs.writeFileSync(outputPath, buffer)
    await pdfDoc.destroy()
  } catch (error) {
    console.error('Failed to generate PDF thumbnail:', error)
    throw error
  }
}

async function generateMdThumbnail(mdPath: string, outputPath: string): Promise<void> {
  const content = fs.readFileSync(mdPath, 'utf-8')
  const lines = content.split('\n').map((line) => line.trim()).filter((line) => line.length > 0).slice(0, 20)
  const canvas = createCanvas(THUMBNAIL_SIZE, THUMBNAIL_SIZE)
  const ctx = canvas.getContext('2d')
  const gradient = ctx.createLinearGradient(0, 0, THUMBNAIL_SIZE, THUMBNAIL_SIZE)
  gradient.addColorStop(0, '#1a1a1a')
  gradient.addColorStop(1, '#0f0f0f')
  ctx.fillStyle = gradient
  ctx.fillRect(0, 0, THUMBNAIL_SIZE, THUMBNAIL_SIZE)
  ctx.fillStyle = '#e0e0e0'
  ctx.font = '10px sans-serif'
  const lineHeight = 14
  const padding = 12
  const maxWidth = THUMBNAIL_SIZE - padding * 2
  lines.forEach((line, i) => {
    const y = padding + i * lineHeight + 10
    if (y > THUMBNAIL_SIZE - padding) return
    let displayText = line
    const maxChars = 40
    if (line.length > maxChars) {
      displayText = line.substring(0, maxChars) + '...'
    }
    ctx.fillText(displayText, padding, y, maxWidth)
  })
  const buffer = canvas.toBuffer('image/png')
  fs.writeFileSync(outputPath, buffer)
}

export function getThumbnailPath(thumbnailName: string): string {
  return path.join(getThumbnailsPath(), thumbnailName)
}

export function thumbnailExists(thumbnailName: string): boolean {
  return fs.existsSync(getThumbnailPath(thumbnailName))
}

export function deleteThumbnail(thumbnailName: string): boolean {
  try {
    const fullPath = getThumbnailPath(thumbnailName)
    if (fs.existsSync(fullPath)) {
      fs.unlinkSync(fullPath)
      return true
    }
    return false
  } catch {
    return false
  }
}
