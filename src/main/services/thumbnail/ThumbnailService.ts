import path from 'node:path'
import fs from 'node:fs'
import { pathToFileURL } from 'node:url'
import { createCanvas, GlobalFonts } from '@napi-rs/canvas'
import sharp from 'sharp'
import { BrowserWindow } from 'electron'
import type { App } from 'electron'
import { pmJsonToMarkdown } from '@/shared/editor/config'
import { getDatabase } from '../database'
import { getFullFilePath, type SupportedFileType } from '../files'
import { notifyDocumentPipelineChanged } from '../knowledge/DocumentPipelineService'
import { getNote } from '../notes'

import { THUMBNAIL_CONFIG } from '@/shared/config'

const THUMBNAILS_DIR = 'thumbnails'
const MAX_CONCURRENT = 2
const WEB_SNAPSHOT_WINDOW_WIDTH = 1280
const WEB_SNAPSHOT_WINDOW_HEIGHT = 800
const WEB_SNAPSHOT_TIMEOUT_MS = 15000
const WEB_SNAPSHOT_SETTLE_MS = 1200
const WEB_SNAPSHOT_READY_TIMEOUT_MS = 9000
const WEB_SNAPSHOT_CAPTURE_RETRY_COUNT = 4
const WEB_SNAPSHOT_CAPTURE_RETRY_BASE_DELAY_MS = 450
const WEB_SNAPSHOT_STABLE_MS = 800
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

export function enqueuePendingThumbnails(): void {
  const db = getDatabase()
  const rows = db
    .prepare(`
      SELECT id
      FROM documents
      WHERE thumbnail_status IS NULL
         OR thumbnail_status = 'pending'
    `)
    .all() as Array<{ id: string }>

  rows.forEach(({ id }) => {
    addToQueue(id)
  })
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
 * Supports: PDF, Markdown files, and ProseMirror notes.
 *
 * For notes: Converts ProseMirror JSON → Markdown → PNG using marknative.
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
    notifyThumbnailStatusChanged(documentId, doc.folder_id, 'generating', null)

    const thumbnailName = `${documentId}.png`
    const thumbnailFullPath = path.join(getThumbnailsPath(), thumbnailName)

    if (doc.file_type === 'note') {
      const note = getNote(doc.storage_path)
      if (!note) throw new Error(`Linked note not found: ${doc.storage_path}`)
      await generateNoteThumbnail(note.content, thumbnailFullPath)
    } else {
      const sourcePath = getFullFilePath(doc.storage_path)
      await generateThumbnailByType(sourcePath, doc.file_type, thumbnailFullPath)
    }

    db.prepare('UPDATE documents SET thumbnail_path = ?, thumbnail_status = ? WHERE id = ?').run(thumbnailName, 'ready', documentId)
    notifyThumbnailStatusChanged(documentId, doc.folder_id, 'ready', thumbnailName)
    console.log(`[ThumbnailService] Generated thumbnail for ${documentId}`)
  } catch (error) {
    console.error(`[ThumbnailService] Failed to generate thumbnail for ${documentId}:`, error)
    db.prepare('UPDATE documents SET thumbnail_status = ? WHERE id = ?').run('failed', documentId)
    const doc = db.prepare('SELECT folder_id FROM documents WHERE id = ?').get(documentId) as
      | { folder_id: string }
      | undefined
    if (doc?.folder_id) {
      notifyThumbnailStatusChanged(documentId, doc.folder_id, 'failed', null)
    }
  }
}

function notifyThumbnailStatusChanged(
  documentId: string,
  folderId: string,
  status: 'generating' | 'ready' | 'failed',
  thumbnailPath: string | null,
): void {
  notifyDocumentPipelineChanged({
    documentId,
    folderId,
    thumbnail: { status, path: thumbnailPath },
  })
}

async function generateThumbnailByType(sourcePath: string, fileType: SupportedFileType, outputPath: string): Promise<void> {
  if (fileType === 'pdf') {
    await generatePdfThumbnail(sourcePath, outputPath)
  } else if (fileType === 'web') {
    await generateWebThumbnail(sourcePath, outputPath)
  } else if (fileType === 'md') {
    await generateMdThumbnail(sourcePath, outputPath)
  } else {
    throw new Error(`Unsupported file type: ${fileType}`)
  }
}

function extractFirstAbsoluteUrl(content: string): string | null {
  const match = content.match(/https?:\/\/[^\s)]+/)
  return match?.[0] ?? null
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms)
  })
}

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  let timeoutId: NodeJS.Timeout | null = null
  try {
    const timeoutPromise = new Promise<never>((_, reject) => {
      timeoutId = setTimeout(() => {
        reject(new Error(`${label} timed out after ${timeoutMs}ms`))
      }, timeoutMs)
    })
    return await Promise.race([promise, timeoutPromise])
  } finally {
    if (timeoutId) {
      clearTimeout(timeoutId)
    }
  }
}

async function generateWebThumbnail(mdPath: string, outputPath: string): Promise<void> {
  const content = fs.readFileSync(mdPath, 'utf-8')
  const rawUrl = extractFirstAbsoluteUrl(content)
  if (!rawUrl) {
    throw new Error('WEB_DOCUMENT_URL_NOT_FOUND')
  }

  const url = new URL(rawUrl)
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error(`Unsupported web url protocol: ${url.protocol}`)
  }

  const win = new BrowserWindow({
    show: false,
    width: WEB_SNAPSHOT_WINDOW_WIDTH,
    height: WEB_SNAPSHOT_WINDOW_HEIGHT,
    backgroundColor: '#ffffff',
    webPreferences: {
      sandbox: true
    }
  })

  try {
    await withTimeout(
      win.loadURL(url.toString(), {
        userAgent:
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36'
      }),
      WEB_SNAPSHOT_TIMEOUT_MS,
      'Web page load'
    )
    await waitForWebContentReady(win)
    await delay(WEB_SNAPSHOT_SETTLE_MS)
    const image = await captureWebSnapshotWithRetry(win)
    const buffer = await sharp(image.toPNG())
      .resize(THUMBNAIL_CONFIG.WIDTH, THUMBNAIL_CONFIG.HEIGHT, {
        fit: 'cover',
        position: 'top'
      })
      .png()
      .toBuffer()
    fs.writeFileSync(outputPath, buffer)
  } catch (error) {
    console.warn('[ThumbnailService] Web snapshot failed after retries:', error)
    throw error
  } finally {
    if (!win.isDestroyed()) {
      win.destroy()
    }
  }
}

async function captureWebSnapshotWithRetry(win: BrowserWindow): Promise<Electron.NativeImage> {
  let lastError: Error | null = null

  for (let attempt = 0; attempt < WEB_SNAPSHOT_CAPTURE_RETRY_COUNT; attempt += 1) {
    try {
      const hasLoadingState = await detectWebLoadingState(win)
      if (hasLoadingState) {
        throw new Error('WEB_PAGE_STILL_LOADING')
      }

      await win.webContents.executeJavaScript('window.scrollTo(0, 0)')
      await win.webContents.executeJavaScript(
        'new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))'
      )
      return await withTimeout(win.webContents.capturePage(), 5000, 'Web snapshot')
    } catch (error) {
      lastError = error instanceof Error ? error : new Error(String(error))

      if (attempt >= WEB_SNAPSHOT_CAPTURE_RETRY_COUNT - 1) {
        break
      }

      const backoff = WEB_SNAPSHOT_CAPTURE_RETRY_BASE_DELAY_MS * 2 ** attempt
      await delay(backoff)
    }
  }

  throw lastError ?? new Error('WEB_SNAPSHOT_FAILED')
}

async function waitForWebContentReady(win: BrowserWindow): Promise<void> {
  await withTimeout(
    win.webContents.executeJavaScript(
      `(function () {
        return new Promise(function (resolve) {
          var start = Date.now();
          var timeoutMs = ${WEB_SNAPSHOT_READY_TIMEOUT_MS};
          var stableMs = ${WEB_SNAPSHOT_STABLE_MS};
          var lastMutationTs = Date.now();
          var observedRoot = document.documentElement || document.body;
          var observer = null;

          function hasMeaningfulContent() {
            if (!document.body) return false;
            if ((document.body.innerText || '').trim().length > 0) return true;
            return document.body.children.length > 0;
          }

          function hasSkeletonSignals() {
            if (!document.body) return false;

            var selector =
              '[class*="skeleton" i],[class*="shimmer" i],[class*="placeholder" i],[data-loading="true"],[aria-busy="true"]';
            if (document.querySelector(selector)) return true;

            var elements = document.querySelectorAll('*');
            for (var i = 0; i < elements.length; i += 1) {
              var style = window.getComputedStyle(elements[i]);
              var animationName = style && style.animationName ? style.animationName : '';
              if (animationName && animationName !== 'none' && /(shimmer|skeleton|pulse|loading)/i.test(animationName)) {
                return true;
              }
            }

            return false;
          }

          function finish() {
            if (observer) observer.disconnect();
            resolve(true);
          }

          function check() {
            var now = Date.now();
            var quietEnough = now - lastMutationTs >= stableMs;
            var complete = document.readyState === 'complete';
            var contentReady = hasMeaningfulContent();
            var loadingSignals = hasSkeletonSignals();

            if (complete && quietEnough && contentReady && !loadingSignals) {
              finish();
              return;
            }

            if (now - start >= timeoutMs) {
              finish();
              return;
            }

            requestAnimationFrame(check);
          }

          if (observedRoot && window.MutationObserver) {
            observer = new MutationObserver(function () {
              lastMutationTs = Date.now();
            });
            observer.observe(observedRoot, {
              childList: true,
              subtree: true,
              attributes: true,
              characterData: true
            });
          }

          var fontsReady = document.fonts && document.fonts.ready
            ? document.fonts.ready
            : Promise.resolve();

          fontsReady
            .catch(function () {
              return undefined;
            })
            .finally(function () {
              requestAnimationFrame(check);
            });
        });
      })();`
    ),
    WEB_SNAPSHOT_READY_TIMEOUT_MS + 2000,
    'Web content settle'
  )
}

async function detectWebLoadingState(win: BrowserWindow): Promise<boolean> {
  return withTimeout(
    win.webContents.executeJavaScript(
      `(function () {
        if (!document.body) return false;
        var selector =
          '[class*="skeleton" i],[class*="shimmer" i],[class*="placeholder" i],[data-loading="true"],[aria-busy="true"]';
        if (document.querySelector(selector)) return true;
        var elements = document.querySelectorAll('*');
        for (var i = 0; i < elements.length; i += 1) {
          var style = window.getComputedStyle(elements[i]);
          var animationName = style && style.animationName ? style.animationName : '';
          if (animationName && animationName !== 'none' && /(shimmer|skeleton|pulse|loading)/i.test(animationName)) {
            return true;
          }
        }
        return false;
      })();`
    ),
    1500,
    'Web loading detect'
  ) as Promise<boolean>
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
 * Uses marknative for Canvas-based rendering.
 *
 * Strategy:
 * 1. Render exactly the first page fixed to THUMBNAIL_CONFIG.WIDTH x THUMBNAIL_CONFIG.HEIGHT.
 * 2. This natively provides exact dimensions without need for Sharp post-processing.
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

  // Use singlePage: true to prevent pagination layout gaps.
  // We'll render a continuous image and use Sharp to safely crop the top section.
  const pages = await renderMarkdown(normalizedContent, {
    format: 'png',
    singlePage: false,
    scale: 1,
    theme: {
      page: {
        width: THUMBNAIL_CONFIG.WIDTH,
        margin: { top: 32, right: 40, bottom: 32, left: 40 }
      }
    }
  })

  const firstPage = pages[0]
  if (!firstPage || firstPage.format !== 'png' || firstPage.data.byteLength === 0) {
    throw new Error('Marknative did not return PNG thumbnail output')
  }

  console.log(`[ThumbnailService] Generated fixed dimension marknative thumbnail`)

  // Directly save the exact size PNG output from marknative
  fs.writeFileSync(outputPath, Buffer.from(firstPage.data))
}

async function generateNoteThumbnail(noteContent: string, outputPath: string): Promise<void> {
  const normalizedContent = noteContent.trim()
  if (!normalizedContent) {
    throw new Error('Cannot generate note thumbnail from empty note content')
  }

  const markdown = pmJsonToMarkdown(noteContent)
  if (!markdown.trim()) {
    throw new Error('ProseMirror to Markdown conversion produced empty result')
  }

  await generateMdThumbnailFromContent(markdown, outputPath)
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
