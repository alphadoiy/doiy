import path from 'node:path'
import fs from 'node:fs'
import { pathToFileURL } from 'node:url'
import { createCanvas } from '@napi-rs/canvas'
import { BrowserWindow } from 'electron'
import type { App } from 'electron'
import { getDatabase } from '../database'
import { getFullFilePath, type SupportedFileType } from '../files'
import { IPC_CHANNELS } from '../../ipc/channels'

const THUMBNAILS_DIR = 'thumbnails'
const THUMBNAIL_SIZE = 300
const MAX_CONCURRENT = 2

interface ThumbnailDocumentRow {
  storage_path: string
  file_type: SupportedFileType
  folder_id: string
}

let thumbnailsPath: string | null = null
let processingQueue: string[] = []
const queuedDocumentIds = new Set<string>()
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
  if (queuedDocumentIds.has(documentId)) return
  queuedDocumentIds.add(documentId)
  processingQueue.push(documentId)
  if (!isProcessing) {
    processQueue()
  }
}

async function processQueue(): Promise<void> {
  if (isProcessing || processingQueue.length === 0) return
  isProcessing = true
  const batch = processingQueue.splice(0, MAX_CONCURRENT)
  batch.forEach((id) => queuedDocumentIds.delete(id))
  await Promise.allSettled(batch.map((id) => generateThumbnail(id)))
  isProcessing = false
  if (processingQueue.length > 0) {
    processQueue()
  }
}

export async function generateThumbnail(documentId: string): Promise<void> {
  const db = getDatabase()
  try {
    const doc = db.prepare('SELECT storage_path, file_type, folder_id FROM documents WHERE id = ?').get(documentId) as
      | ThumbnailDocumentRow
      | undefined
    if (!doc) throw new Error(`Document not found: ${documentId}`)

    db.prepare('UPDATE documents SET thumbnail_status = ? WHERE id = ?').run('generating', documentId)

    const sourcePath = getFullFilePath(doc.storage_path)
    const thumbnailName = `${documentId}.png`
    const thumbnailFullPath = path.join(getThumbnailsPath(), thumbnailName)
    await generateThumbnailByType(sourcePath, doc.file_type, thumbnailFullPath)

    db.prepare('UPDATE documents SET thumbnail_path = ?, thumbnail_status = ? WHERE id = ?').run(thumbnailName, 'ready', documentId)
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

async function generateThumbnailByType(sourcePath: string, fileType: SupportedFileType, outputPath: string): Promise<void> {
  if (fileType === 'pdf') {
    await generatePdfThumbnail(sourcePath, outputPath)
  } else if (fileType === 'md') {
    await generateMdThumbnail(sourcePath, outputPath)
  } else {
    throw new Error(`Unsupported file type: ${fileType}`)
  }
}

async function generatePdfThumbnail(pdfPath: string, outputPath: string): Promise<void> {
  try {
    // 动态导入以避免在主进程启动时加载 pdfjs-dist。
    // legacy build 会在 Node 环境下自动使用其内置的 canvas/node 适配逻辑。
    const pdfjsLib = await import('pdfjs-dist/legacy/build/pdf.mjs')

    const data = new Uint8Array(fs.readFileSync(pdfPath))
    const standardFontsPath = path.join(process.cwd(), 'node_modules/pdfjs-dist/standard_fonts')
    const standardFontDataUrl = fs.existsSync(standardFontsPath)
      ? `${pathToFileURL(standardFontsPath).href}/`
      : undefined
    const loadingTask = pdfjsLib.getDocument({
      data,
      useSystemFonts: true,
      ...(standardFontDataUrl ? { standardFontDataUrl } : {})
    })
    const pdfDoc = await loadingTask.promise
    const page = await pdfDoc.getPage(1)
    const viewport = page.getViewport({ scale: 1 })
    const scale = THUMBNAIL_SIZE / Math.max(viewport.width, viewport.height)
    const scaledViewport = page.getViewport({ scale })
    const canvas = createCanvas(scaledViewport.width, scaledViewport.height)

    await page.render({
      // pdfjs-dist 在 Node 环境下可使用 @napi-rs/canvas，但其 render 参数类型仍声明为 DOM HTMLCanvasElement。
      // 这里在库边界做一次局部类型适配，避免把断言扩散到业务逻辑中。
      canvas: canvas as unknown as HTMLCanvasElement,
      viewport: scaledViewport
    }).promise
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
    fs.unlinkSync(getThumbnailPath(thumbnailName))
    return true
  } catch {
    return false
  }
}
