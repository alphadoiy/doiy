/**
 * Ingest Worker — runs inside an Electron utilityProcess.
 *
 * Handles CPU-intensive document chunking (including PDF text extraction
 * via pdfjs-dist) and embedding generation (HTTP calls to embedding API).
 * Results are sent back to main for DB persistence.
 */

import fs from 'node:fs'
import path from 'node:path'
import { createHash, randomUUID } from 'node:crypto'
import type {
  IngestWorkerRequest,
  IngestWorkerResponse,
  IngestWorkerChunk,
  IngestWorkerEmbedding,
  DbProxyResponse,
} from '@/shared/worker-protocol'
import { initDatabaseProxy, handleDbResponse } from '../services/database/DatabaseProxy'

const CHUNK_TARGET_CHARS = 1200
const CHUNK_OVERLAP_CHARS = 180
const EMBEDDING_BATCH_SIZE = 16

let workerConfig: { dbPath: string; userDataPath: string } | null = null
const activeAbortControllers = new Map<string, AbortController>()

function send(msg: IngestWorkerResponse): void {
  process.parentPort.postMessage(msg)
}

// ── Text extraction ────────────────────────────────────────────────────────────

type RegionText = {
  regionType: 'page' | 'section'
  regionKey: string
  regionHash: string
  text: string
  regionStartOffset?: number
  page?: number
  sectionTitle?: string
}

function normalizeText(text: string): string {
  return text
    .replace(/\r\n/g, '\n')
    .replace(/\u0000/g, ' ')
    .replace(/[\t\f\v]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ ]{2,}/g, ' ')
    .trim()
}

function hashContent(text: string): string {
  return createHash('sha256').update(text).digest('hex')
}

async function extractPdfText(filePath: string): Promise<{ text: string; regions: RegionText[] }> {
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs' as string)
  const data = new Uint8Array(fs.readFileSync(filePath))
  const doc = await getDocument({ data, useSystemFonts: true }).promise
  const regions: RegionText[] = []
  const allTexts: string[] = []
  let globalOffset = 0

  for (let pageNum = 1; pageNum <= doc.numPages; pageNum++) {
    const page = await doc.getPage(pageNum)
    const content = await page.getTextContent()
    const pageText = normalizeText(content.items.map((item: any) => item.str ?? '').join(' '))
    if (!pageText) continue

    const regionKey = `page:${pageNum}`
    regions.push({
      regionType: 'page',
      regionKey,
      regionHash: hashContent(pageText),
      text: pageText,
      regionStartOffset: globalOffset,
      page: pageNum,
    })
    allTexts.push(pageText)
    globalOffset += pageText.length + 1
  }

  return { text: allTexts.join('\n'), regions }
}

function extractMarkdownText(content: string): { text: string; regions: RegionText[] } {
  const normalized = normalizeText(content)
  if (!normalized) return { text: '', regions: [] }

  const headingRegex = /^(#{1,3})\s+(.+)$/gm
  const regions: RegionText[] = []
  let lastIndex = 0
  let match: RegExpExecArray | null

  while ((match = headingRegex.exec(normalized)) !== null) {
    if (match.index > lastIndex) {
      const sectionText = normalized.slice(lastIndex, match.index).trim()
      if (sectionText) {
        const key = regions.length === 0 ? 'section:root' : `section:${regions.length}`
        regions.push({
          regionType: 'section',
          regionKey: key,
          regionHash: hashContent(sectionText),
          text: sectionText,
          regionStartOffset: lastIndex,
        })
      }
    }
    lastIndex = match.index
  }

  const remaining = normalized.slice(lastIndex).trim()
  if (remaining) {
    const key = regions.length === 0 ? 'section:root' : `section:${regions.length}`
    regions.push({
      regionType: 'section',
      regionKey: key,
      regionHash: hashContent(remaining),
      text: remaining,
      regionStartOffset: lastIndex,
    })
  }

  if (regions.length === 0) {
    regions.push({
      regionType: 'section',
      regionKey: 'section:root',
      regionHash: hashContent(normalized),
      text: normalized,
      regionStartOffset: 0,
    })
  }

  return { text: normalized, regions }
}

// ── Chunking ───────────────────────────────────────────────────────────────────

function buildChunks(documentId: string, documentName: string, regions: RegionText[]): IngestWorkerChunk[] {
  const chunks: IngestWorkerChunk[] = []
  let globalIndex = 0

  for (const region of regions) {
    const text = region.text
    if (!text.trim()) continue

    let start = 0
    let localOrdinal = 0
    while (start < text.length) {
      const end = Math.min(start + CHUNK_TARGET_CHARS, text.length)
      const chunkText = text.slice(start, end)
      const identity = hashContent(`${documentId}::${region.regionType}::${region.regionKey}::${localOrdinal}`)

      chunks.push({
        id: randomUUID(),
        documentId,
        documentName,
        chunkIndex: globalIndex,
        chunkIdentity: identity,
        regionType: region.regionType,
        regionKey: region.regionKey,
        regionHash: region.regionHash,
        content: chunkText,
        contentHash: hashContent(chunkText),
        charCount: chunkText.length,
        tokenCount: Math.max(1, Math.ceil(chunkText.length / 4)),
        startOffset: (region.regionStartOffset ?? 0) + start,
        endOffset: (region.regionStartOffset ?? 0) + end,
        offsetScope: region.regionType === 'page' ? 'region' : 'document',
        page: region.page,
        sectionTitle: region.sectionTitle,
      })

      globalIndex++
      localOrdinal++
      start = end > start ? end - CHUNK_OVERLAP_CHARS : end + 1
      if (start >= text.length) break
      if (end === text.length) break
    }
  }

  return chunks
}

// ── Embedding ──────────────────────────────────────────────────────────────────

async function loadEmbeddingConfig(): Promise<{
  model: string; baseUrl: string; apiKey: string | undefined; dimensions?: number
}> {
  const prefsPath = path.join(workerConfig!.userDataPath, 'preferences.json')
  try {
    const raw = fs.readFileSync(prefsPath, 'utf8')
    const parsed = JSON.parse(raw) as Record<string, unknown>
    return {
      model: (parsed.embedding_model as string) || '',
      baseUrl: (parsed.embedding_base_url as string) || '',
      apiKey: undefined,
      dimensions: typeof parsed.embedding_dimensions === 'number' ? parsed.embedding_dimensions : undefined,
    }
  } catch {
    return { model: '', baseUrl: '', apiKey: undefined }
  }
}

async function embedBatch(inputs: Array<{ id: string; text: string }>): Promise<IngestWorkerEmbedding[]> {
  if (inputs.length === 0) return []

  const config = await loadEmbeddingConfig()
  if (!config.baseUrl.trim() || !config.model.trim()) {
    throw new Error('Embedding configuration is incomplete.')
  }

  const url = `${config.baseUrl.replace(/\/+$/, '')}/embeddings`
  const results: IngestWorkerEmbedding[] = []

  for (let i = 0; i < inputs.length; i += EMBEDDING_BATCH_SIZE) {
    const batch = inputs.slice(i, i + EMBEDDING_BATCH_SIZE)
    const payload: Record<string, unknown> = {
      model: config.model,
      input: batch.map((item) => item.text),
    }
    if (typeof config.dimensions === 'number' && Number.isFinite(config.dimensions)) {
      payload.dimensions = config.dimensions
    }

    const headers: Record<string, string> = { 'Content-Type': 'application/json' }
    if (config.apiKey) headers.Authorization = `Bearer ${config.apiKey}`

    const response = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    })

    if (!response.ok) {
      const errorText = await response.text().catch(() => '')
      throw new Error(`Embedding API error ${response.status}: ${errorText}`)
    }

    const json = await response.json() as { data: Array<{ embedding: number[] }> }
    for (let j = 0; j < batch.length; j++) {
      results.push({
        chunkId: batch[j].id,
        modelName: config.model,
        vector: json.data[j].embedding,
      })
    }
  }

  return results
}

// ── Main ingest flow ───────────────────────────────────────────────────────────

async function ingestDocument(id: string, params: {
  documentId: string; documentPath: string; documentName: string; fileType: string
}): Promise<void> {
  const abortController = new AbortController()
  activeAbortControllers.set(id, abortController)

  try {
    send({ type: 'ingest-progress', id, stage: 'extracting' })

    let text: string
    let regions: RegionText[]

    if (params.fileType === 'pdf') {
      const result = await extractPdfText(params.documentPath)
      text = result.text
      regions = result.regions
    } else {
      const content = fs.readFileSync(params.documentPath, 'utf8')
      const result = extractMarkdownText(content)
      text = result.text
      regions = result.regions
    }

    if (!text.trim()) {
      send({ type: 'ingest-complete', id, chunks: [], embeddings: [], contentVersion: hashContent('') })
      return
    }

    const contentVersion = hashContent(text)
    send({ type: 'ingest-progress', id, stage: 'chunking' })

    const chunks = buildChunks(params.documentId, params.documentName, regions)

    send({ type: 'ingest-progress', id, stage: 'embedding', detail: `${chunks.length} chunks` })

    const embeddings = await embedBatch(chunks.map((c) => ({ id: c.id, text: c.content })))

    send({ type: 'ingest-complete', id, chunks, embeddings, contentVersion })
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    send({ type: 'ingest-error', id, error: { code: 'INGEST_FAILED', message } })
  } finally {
    activeAbortControllers.delete(id)
  }
}

// ── Message handler ────────────────────────────────────────────────────────────

function handleMessage(message: unknown): void {
  if (!message || typeof message !== 'object') return
  const msg = message as Record<string, unknown>

  if (msg.type === 'db-response') {
    handleDbResponse(msg as unknown as DbProxyResponse)
    return
  }

  const request = msg as unknown as IngestWorkerRequest

  switch (request.type) {
    case 'init':
      workerConfig = { dbPath: request.dbPath, userDataPath: request.userDataPath }
      send({ type: 'ready' })
      break
    case 'ingest-document':
      void ingestDocument(request.id, request.params)
      break
    case 'cancel-ingest': {
      const controller = activeAbortControllers.get(request.id)
      if (controller) controller.abort('cancelled')
      break
    }
  }
}

initDatabaseProxy((msg) => process.parentPort.postMessage(msg))
process.parentPort.on('message', (event) => handleMessage(event.data))
