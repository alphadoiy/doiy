import type { Document } from '@/shared/ipc'
import { getDocumentById } from '../knowledge'
import { getLogger } from '../logging/LoggerService'
import { ChunkingService } from '../retrieval/ChunkingService'

const logger = getLogger('wiki.source')

export type WikiErrorCode =
  | 'WIKI_SOURCE_NOT_FOUND'
  | 'WIKI_MODEL_NOT_CONFIGURED'
  | 'WIKI_MODEL_API_ERROR'
  | 'WIKI_EMPTY_RESPONSE'
  | 'WIKI_QUERY_REQUIRED'
  | 'WIKI_COMPILE_FAILED'
  | 'WIKI_WRITEBACK_FAILED'

export type CodedWikiError = Error & { code: WikiErrorCode }

export const WIKI_SOURCE_CONTEXT_MAX_CHARS = 16000

export interface WikiSourceContent {
  sourceId: string
  sourceName: string
  fileType: Document['fileType']
  text: string
  contentHash: string
  skipped: boolean
  skipReason?: string
}

export interface WikiSourceSnapshot {
  sourceId: string
  sourceName: string
  fileType: Document['fileType']
  text: string
  contentHash: string
  skipped: boolean
  skipReason?: string
}

export interface LoadWikiSourceOptions {
  allowWebLiveFetch?: boolean
  allowWebFallback?: boolean
}

export function createWikiError(code: WikiErrorCode, message: string): CodedWikiError {
  const error = new Error(message) as CodedWikiError
  error.code = code
  return error
}

export function clipWikiSourceText(text: string, max = WIKI_SOURCE_CONTEXT_MAX_CHARS): string {
  return text.length > max ? text.slice(0, max) : text
}

export function toWikiSourceSnapshot(source: WikiSourceContent, maxChars = WIKI_SOURCE_CONTEXT_MAX_CHARS): WikiSourceSnapshot {
  return {
    sourceId: source.sourceId,
    sourceName: source.sourceName,
    fileType: source.fileType,
    text: clipWikiSourceText(source.text, maxChars),
    contentHash: source.contentHash,
    skipped: source.skipped,
    skipReason: source.skipReason,
  }
}

export class WikiSourceService {
  private readonly chunkingService = new ChunkingService()

  async loadSource(sourceId: string, options?: LoadWikiSourceOptions): Promise<WikiSourceContent> {
    const document = getDocumentById(sourceId)
    if (!document) {
      throw createWikiError('WIKI_SOURCE_NOT_FOUND', `Wiki source not found: ${sourceId}`)
    }

    const extracted = await this.chunkingService.extractNormalizedText(
      document,
      document.fileType === 'web'
        ? {
            allowWebLiveFetch: options?.allowWebLiveFetch ?? true,
            allowWebFallback: options?.allowWebFallback ?? true,
          }
        : undefined,
    )

    const contentHash = this.chunkingService.computeContentVersion(extracted.text)
    logger.info({
      sourceId: document.id,
      sourceName: document.originalName,
      fileType: document.fileType,
      textLength: extracted.text.length,
      skipped: extracted.skipped,
      skipReason: extracted.skipReason,
      contentHash,
    }, 'wiki source loaded')

    return {
      sourceId: document.id,
      sourceName: document.originalName,
      fileType: document.fileType,
      text: extracted.text,
      contentHash,
      skipped: extracted.skipped,
      skipReason: extracted.skipReason,
    }
  }
}

