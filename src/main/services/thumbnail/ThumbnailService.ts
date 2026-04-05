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
import sharp from 'sharp'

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
    const targetWidth = 800
    const viewport = page.getViewport({ scale: 1 })
    const scale = targetWidth / viewport.width
    const scaledViewport = page.getViewport({ scale })
    const sourceCanvas = createCanvas(scaledViewport.width, scaledViewport.height)
    
    // Fill with white background
    const ctx = sourceCanvas.getContext('2d')
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, scaledViewport.width, scaledViewport.height)

    await page.render({
      canvas: sourceCanvas as unknown as HTMLCanvasElement,
      viewport: scaledViewport,
      background: 'white'
    }).promise

    const buffer = sourceCanvas.toBuffer('image/png')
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
 * Uses marknative 0.3.1 for Canvas-based rendering with singlePage mode.
 * 
 * Strategy:
 * 1. Render markdown at 1920px width with scale=1 (produces ~1920x??? image, height auto)
 * 2. Crop top portion at 16:10 ratio to fit thumbnail container
 * 3. Scale down to final 960x600 thumbnail size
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

  // CJK font stack for Chinese/Japanese/Korean support
  const cjkFontStack = '"PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans CJK SC", sans-serif'
  
  // Use marknative 0.3.1's built-in 'github' theme as base with page width override.
  // singlePage=true means height auto-adjusts to content (max 16384px).
  // scale=1 for faster rendering since we'll crop and scale anyway.
  // Render directly at 960px width (final thumbnail size) to avoid unnecessary scaling
  const pages = await renderMarkdown(normalizedContent, {
    format: 'png',
    singlePage: true,
    scale: 1,
    theme: {
      page: {
        width: 960,
        margin: { top: 32, right: 40, bottom: 32, left: 40 }
      },
      blocks: {
        paragraph: {
          marginBottom: 16
        },
        heading: {
          marginTop: 24,
          marginBottom: 12
        },
        list: {
          marginBottom: 16,
          itemGap: 8,
          indent: 24
        },
        code: {
          marginBottom: 16,
          padding: 12
        },
        quote: {
          marginBottom: 16,
          padding: 12
        },
        table: {
          marginBottom: 16,
          cellPadding: 8
        },
        image: {
          marginBottom: 16
        },
        math: {
          marginBottom: 16,
          padding: 12
        }
      },
      typography: {
        h1: { font: `bold 48px ${cjkFontStack}`, lineHeight: 1.3 },
        h2: { font: `bold 40px ${cjkFontStack}`, lineHeight: 1.35 },
        h3: { font: `bold 34px ${cjkFontStack}`, lineHeight: 1.4 },
        h4: { font: `600 28px ${cjkFontStack}`, lineHeight: 1.4 },
        body: { font: `400 24px ${cjkFontStack}`, lineHeight: 1.6 },
        code: { font: '400 22px "SF Mono", Menlo, Monaco, monospace', lineHeight: 1.5 }
      },
      colors: {
        background: '#ffffff',
        text: '#24292f',
        link: '#0969da',
        mutedText: '#656d76',
        border: '#d0d7de',
        subtleBorder: '#d8dee4',
        codeBackground: '#f6f8fa',
        quoteBackground: '#f6f8fa',
        quoteBorder: '#d0d7de'
      }
    }
  })

  const firstPage = pages[0]
  if (!firstPage || firstPage.format !== 'png' || firstPage.data.byteLength === 0) {
    throw new Error('Marknative did not return PNG thumbnail output')
  }

  // Use sharp to process marknative output (avoids CJK font issues with @napi-rs/canvas drawImage)
  const rawBuffer = Buffer.from(firstPage.data)
  const metadata = await sharp(rawBuffer).metadata()
  const sourceWidth = metadata.width ?? 960
  const sourceHeight = metadata.height ?? 600
  
  console.log(`[ThumbnailService] Marknative output size: ${sourceWidth}x${sourceHeight}`)
  
  let outputBuffer: Buffer
  
  if (sourceHeight <= THUMBNAIL_HEIGHT) {
    // Content fits - composite onto white background
    console.log(`[ThumbnailService] Content fits: ${sourceWidth}x${sourceHeight}, placing at top`)
    
    outputBuffer = await sharp({
      create: {
        width: THUMBNAIL_WIDTH,
        height: THUMBNAIL_HEIGHT,
        channels: 4,
        background: { r: 255, g: 255, b: 255, alpha: 1 }
      }
    })
    .composite([{ input: rawBuffer, top: 0, left: 0 }])
    .png()
    .toBuffer()
  } else {
    // Content taller than target - crop bottom
    console.log(`[ThumbnailService] Cropping: using top ${sourceWidth}x${THUMBNAIL_HEIGHT} of source`)
    
    outputBuffer = await sharp(rawBuffer)
      .extract({ left: 0, top: 0, width: sourceWidth, height: THUMBNAIL_HEIGHT })
      .png()
      .toBuffer()
  }
  
  fs.writeFileSync(outputPath, outputBuffer)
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
  console.log(`[ThumbnailService] Lexical JSON length: ${noteContent.length}`)
  console.log(`[ThumbnailService] Converted Markdown length: ${markdown.length}`)
  console.log(`[ThumbnailService] Markdown preview: ${markdown.slice(0, 200)}...`)
  
  if (!markdown.trim()) {
    throw new Error('Lexical to Markdown conversion produced empty result')
  }
  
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
