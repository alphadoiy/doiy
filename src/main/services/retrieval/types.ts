import type { DocumentIndexStatus } from '@/shared/ipc'

export type RetrievalChunk = {
  id: string
  documentId: string
  documentName: string
  chunkIndex: number
  chunkIdentity: string
  regionType: 'page' | 'section'
  regionKey: string
  regionHash: string
  content: string
  contentHash: string
  charCount: number
  tokenCount: number
  startOffset: number
  endOffset: number
  offsetScope: 'document' | 'region'
  page?: number
  paragraph?: number
  sectionTitle?: string
}

export type ChunkRecord = RetrievalChunk & {
  createdAt: number
  updatedAt: number
}

export type EmbeddingRecord = {
  chunkId: string
  modelName: string
  dimensions: number
  vector: number[]
  createdAt: number
}

export type SearchScope = {
  mode: 'global' | 'focused'
  contextDocumentIds?: string[]
}

export type SearchResult = {
  chunks: RetrievalChunk[]
  citations: Array<{
    chunkId: string
    documentId: string
    documentName: string
    startOffset?: number
    endOffset?: number
    offsetScope?: 'document' | 'region'
    page?: number
    paragraph?: number
    quote: string
  }>
  searchMeta: {
    model: string
    topK: number
    scope: 'global' | 'focused'
    recall: {
      vector: number
      fts: number
    }
    fusion: {
      strategy: 'rrf'
      rrfK: number
      candidateCount: number
    }
    rerankModel: string
    rerankLatencyMs: number
    fallbackUsed: boolean
  }
}

export type EmbeddingRequest = {
  id: string
  text: string
}

export type EmbeddingResponse = {
  id: string
  vector: number[]
}

export type IngestTrigger = 'upload' | 'create' | 'note-update' | 'rebuild' | 'startup-recovery' | 'manual'

export type IngestResult = {
  documentId: string
  status: DocumentIndexStatus['status']
  chunkCount: number
  embeddingCount?: number
  reusedEmbeddingCount?: number
  contentVersion?: string
  indexedVersion?: string
  superseded?: boolean
}

export type RegionText = {
  regionType: 'page' | 'section'
  regionKey: string
  regionHash: string
  text: string
  regionStartOffset?: number
  page?: number
  sectionTitle?: string
}
