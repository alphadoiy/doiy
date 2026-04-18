import type { Document } from '@/shared/ipc'
import type { RegionText } from '../retrieval/types'

export type ParseInput = {
  document: Document
  options?: {
    strictMarkdownNegotiation?: boolean
    allowWebFallback?: boolean
    allowWebLiveFetch?: boolean
  }
}

export type ParseResult = {
  documentId: string
  documentName: string
  text: string
  regions: RegionText[]
  skipped: boolean
  skipReason?: string
  metadata?: Record<string, unknown>
}

export type ParserExtractedData = {
  rawText: string
  regions?: RegionText[]
  textForIndex?: string
  skipped?: boolean
  skipReason?: string
  metadata?: Record<string, unknown>
}

export interface DocumentParser {
  readonly id: string
  supports(input: ParseInput): boolean
  parse(input: ParseInput): Promise<ParseResult>
}
