import path from 'node:path'
import fs from 'node:fs'
import { pathToFileURL } from 'node:url'
import { createCanvas, GlobalFonts } from '@napi-rs/canvas'
import { BrowserWindow } from 'electron'
import type { App } from 'electron'
import { createEditor } from 'lexical'
import { $convertToMarkdownString } from '@lexical/markdown'
import { notesEditorNodes, notesMarkdownTransformers } from '@/shared/editor/config'
import { getDatabase } from '../database'
import { getFullFilePath, type SupportedFileType } from '../files'
import { IPC_CHANNELS } from '../../ipc/channels'
import { getNote } from '../notes'

const THUMBNAILS_DIR = 'thumbnails'
const THUMBNAIL_SIZE = 300
const MAX_CONCURRENT = 2
const THUMBNAIL_WIDTH = 960
const THUMBNAIL_HEIGHT = 600

interface ThumbnailDocumentRow {
  storage_path: string
  file_type: SupportedFileType
  folder_id: string
}

let thumbnailsPath: string | null = null
let processingQueue: string[] = []
const queuedDocumentIds = new Set<string>()
let isProcessing = false

// CJK font family name used in canvas ctx.font strings
let cjkFont = 'sans-serif'

function registerCJKFonts(): void {
  // @napi-rs/canvas uses Skia which has no built-in CJK fallback.
  // We try common macOS system fonts in priority order.
  const candidates: Array<{ path: string; alias: string }> = [
    { path: '/System/Library/Fonts/STHeiti Medium.ttc', alias: 'STHeiti' },
    { path: '/System/Library/Fonts/STHeiti Light.ttc',  alias: 'STHeitiLight' },
    { path: '/System/Library/Fonts/Hiragino Sans GB.ttc', alias: 'HiraginoSansGB' },
    // Linux fallback (CI / other platforms)
    { path: '/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc', alias: 'NotoSansCJK' },
    { path: '/usr/share/fonts/truetype/noto/NotoSansCJK-Regular.ttc', alias: 'NotoSansCJK' },
  ]

  for (const { path: fontPath, alias } of candidates) {
    if (fs.existsSync(fontPath) && !GlobalFonts.has(alias)) {
      GlobalFonts.registerFromPath(fontPath, alias)
    }
  }

  // Pick the first successfully registered font as our CJK stack
  const registered = ['STHeiti', 'STHeitiLight', 'HiraginoSansGB', 'NotoSansCJK']
    .find((name) => GlobalFonts.has(name))

  if (registered) {
    cjkFont = registered
  }
}

export function initThumbnailService(app: App): string {
  if (thumbnailsPath) return thumbnailsPath
  thumbnailsPath = path.join(app.getPath('userData'), THUMBNAILS_DIR)
  fs.mkdirSync(thumbnailsPath, { recursive: true })
  registerCJKFonts()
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

/**
 * Generate thumbnail for a document by its ID.
 * Supports: PDF, Markdown files, and Lexical notes.
 * 
 * For notes: Converts Lexical JSON → Markdown → PNG using marknative.
 * Falls back to legacy Canvas renderer if conversion fails.
 * 
 * @param documentId - Document UUID
 */
export async function generateThumbnail(documentId: string): Promise<void> {
  const db = getDatabase()
  try {
    const doc = db.prepare('SELECT storage_path, file_type, folder_id FROM documents WHERE id = ?').get(documentId) as
      | ThumbnailDocumentRow
      | undefined
    if (!doc) throw new Error(`Document not found: ${documentId}`)

    db.prepare('UPDATE documents SET thumbnail_status = ? WHERE id = ?').run('generating', documentId)

    const thumbnailName = `${documentId}.png`
    const thumbnailFullPath = path.join(getThumbnailsPath(), thumbnailName)

    if (doc.file_type === 'note') {
      const note = getNote(doc.storage_path)
      if (!note) throw new Error(`Linked note not found: ${doc.storage_path}`)
      await generateNoteThumbnail(note.title, note.content, thumbnailFullPath)
    } else {
      const sourcePath = getFullFilePath(doc.storage_path)
      await generateThumbnailByType(sourcePath, doc.file_type, thumbnailFullPath)
    }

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
    const sourceCanvas = createCanvas(scaledViewport.width, scaledViewport.height)

    await page.render({
      // pdfjs-dist 在 Node 环境下可使用 @napi-rs/canvas，但其 render 参数类型仍声明为 DOM HTMLCanvasElement。
      // 这里在库边界做一次局部类型适配，避免把断言扩散到业务逻辑中。
      canvas: sourceCanvas as unknown as HTMLCanvasElement,
      viewport: scaledViewport
    }).promise

    const targetCanvas = createCanvas(THUMBNAIL_WIDTH, THUMBNAIL_HEIGHT)
    const targetCtx = targetCanvas.getContext('2d')
    targetCtx.fillStyle = '#f7f7f8'
    targetCtx.fillRect(0, 0, THUMBNAIL_WIDTH, THUMBNAIL_HEIGHT)

    const offsetX = (THUMBNAIL_WIDTH - scaledViewport.width) / 2
    const offsetY = (THUMBNAIL_HEIGHT - scaledViewport.height) / 2
    targetCtx.drawImage(sourceCanvas, offsetX, offsetY)

    const buffer = targetCanvas.toBuffer('image/png')
    fs.writeFileSync(outputPath, buffer)
    await pdfDoc.destroy()
  } catch (error) {
    console.error('Failed to generate PDF thumbnail:', error)
    throw error
  }
}

/**
 * Generate thumbnail from Markdown file.
 * Reads file from disk and renders using marknative.
 * 
 * @param mdPath - Path to markdown file
 * @param outputPath - Output PNG file path
 */
async function generateMdThumbnail(mdPath: string, outputPath: string): Promise<void> {
  const content = fs.readFileSync(mdPath, 'utf-8')
  await generateMdThumbnailFromContent(content, outputPath)
}

/**
 * Generate thumbnail from Markdown content string.
 * Used for in-memory Markdown rendering (e.g., from Lexical notes).
 * Uses marknative (https://github.com/liyown/marknative) for Canvas-based rendering.
 * 
 * @param mdContent - Markdown string content
 * @param outputPath - Output PNG file path
 */
async function generateMdThumbnailFromContent(mdContent: string, outputPath: string): Promise<void> {
  const normalizedContent = mdContent.trim()
  if (!normalizedContent) {
    throw new Error('Cannot generate thumbnail from empty markdown content')
  }

  const { renderMarkdown } = await import('marknative')

  const pages = await renderMarkdown(normalizedContent, {
    format: 'png',
    singlePage: true,
    theme: {
      page: {
        width: THUMBNAIL_WIDTH,
        height: THUMBNAIL_HEIGHT,
        margin: {
          top: 48,
          right: 44,
          bottom: 48,
          left: 44
        }
      },
      typography: {
        h1: { font: '700 44px Inter, "Noto Sans CJK SC", sans-serif', lineHeight: 1.2 },
        h2: { font: '650 34px Inter, "Noto Sans CJK SC", sans-serif', lineHeight: 1.24 },
        h3: { font: '650 28px Inter, "Noto Sans CJK SC", sans-serif', lineHeight: 1.28 },
        h4: { font: '600 24px Inter, "Noto Sans CJK SC", sans-serif', lineHeight: 1.32 },
        body: { font: '500 22px Inter, "Noto Sans CJK SC", sans-serif', lineHeight: 1.5 },
        code: { font: '500 20px "SF Mono", Menlo, monospace', lineHeight: 1.45 }
      },
      blocks: {
        paragraph: { marginBottom: 20 },
        heading: { marginTop: 10, marginBottom: 16 },
        list: { marginBottom: 16, itemGap: 10, indent: 24 },
        code: { marginBottom: 16, padding: 14 },
        quote: { marginBottom: 16, padding: 14 },
        table: { marginBottom: 16, cellPadding: 10 },
        image: { marginBottom: 14 }
      },
      colors: {
        background: '#f7f7f8',
        text: '#2f2f33',
        link: '#4f46e5',
        mutedText: '#6b7280',
        border: 'rgba(0, 0, 0, 0.12)',
        subtleBorder: 'rgba(0, 0, 0, 0.08)',
        codeBackground: 'rgba(0, 0, 0, 0.05)',
        quoteBackground: 'rgba(0, 0, 0, 0.04)',
        quoteBorder: 'rgba(0, 0, 0, 0.14)',
        imageBackground: 'rgba(0, 0, 0, 0.05)',
        imageAccent: 'rgba(0, 0, 0, 0.2)',
        checkboxChecked: '#4f46e5',
        checkboxCheckedMark: '#ffffff',
        checkboxUnchecked: 'rgba(0, 0, 0, 0.22)'
      }
    }
  })

  const firstPage = pages[0]
  if (!firstPage || firstPage.format !== 'png' || firstPage.data.byteLength === 0) {
    throw new Error('Marknative did not return PNG thumbnail output')
  }

  const { loadImage } = await import('@napi-rs/canvas')
  const renderedImage = await loadImage(firstPage.data)
  const targetCanvas = createCanvas(THUMBNAIL_WIDTH, THUMBNAIL_HEIGHT)
  const targetCtx = targetCanvas.getContext('2d')
  targetCtx.fillStyle = '#f7f7f8'
  targetCtx.fillRect(0, 0, THUMBNAIL_WIDTH, THUMBNAIL_HEIGHT)

  const sourceWidth = renderedImage.width
  const sourceHeight = renderedImage.height
  if (sourceWidth <= 0 || sourceHeight <= 0) {
    throw new Error(`Invalid rendered thumbnail size: ${sourceWidth}x${sourceHeight}`)
  }

  const scale = Math.min(THUMBNAIL_WIDTH / sourceWidth, THUMBNAIL_HEIGHT / sourceHeight)
  const drawWidth = Math.round(sourceWidth * scale)
  const drawHeight = Math.round(sourceHeight * scale)
  const offsetX = Math.floor((THUMBNAIL_WIDTH - drawWidth) / 2)
  const offsetY = 0

  targetCtx.drawImage(renderedImage, offsetX, offsetY, drawWidth, drawHeight)
  fs.writeFileSync(outputPath, targetCanvas.toBuffer('image/png'))
}


// ── Lexical JSON helpers ──────────────────────────────────────────────────────

/**
 * Convert Lexical JSON to Markdown using official Lexical APIs.
 * Creates a temporary editor instance to parse the JSON state and export as Markdown.
 * 
 * @param lexicalJson - Serialized Lexical EditorState JSON string
 * @returns Markdown string representation of the editor content
 * @throws Error if JSON parsing or editor state conversion fails
 */
function lexicalJsonToMarkdown(lexicalJson: string): string {
  try {
    // Create a temporary editor instance with the same node configuration
    const editor = createEditor({
      nodes: notesEditorNodes,
      onError: (error) => {
        throw error
      },
    })

    // Parse the JSON string into an EditorState
    const editorState = editor.parseEditorState(lexicalJson)

    // Convert to Markdown using the same transformers as the renderer
    const markdown = editorState.read(() => {
      return $convertToMarkdownString(notesMarkdownTransformers)
    })

    return markdown
  } catch (error) {
    console.error('[ThumbnailService] Failed to convert Lexical JSON to Markdown:', error)
    throw new Error(`Lexical to Markdown conversion failed: ${error instanceof Error ? error.message : String(error)}`)
  }
}

/**
 * Generate thumbnail for a note.
 * Note content is stored as Lexical JSON format.
 * 
 * @param _noteTitle - Note title (unused, kept for API compatibility)
 * @param noteContent - Lexical EditorState JSON string
 * @param outputPath - Output PNG file path
 */
async function generateNoteThumbnail(_noteTitle: string, noteContent: string, outputPath: string): Promise<void> {
  const normalizedContent = noteContent.trim()
  if (!normalizedContent) {
    throw new Error('Cannot generate note thumbnail from empty note content')
  }

  const markdown = lexicalJsonToMarkdown(noteContent)
  await generateMdThumbnailFromContent(markdown, outputPath)
}

// ─────────────────────────────────────────────────────────────────────────────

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
