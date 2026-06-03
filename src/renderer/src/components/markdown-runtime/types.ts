export type MarkdownRenderMode = 'streaming' | 'final'

export type MarkdownBlockKind =
  | 'paragraph'
  | 'heading'
  | 'list'
  | 'blockquote'
  | 'code'
  | 'table'
  | 'thematic-break'

export interface MarkdownBlock {
  id: string
  kind: MarkdownBlockKind
  markdown: string
  sealed: true
  sequence: number
}

export interface OpenMarkdownBlock {
  kind: MarkdownBlockKind
  markdown: string
  sealed: false
}

export interface MarkdownRuntimeMetrics {
  rawLength: number
  sealedChars: number
  openBlockChars: number
  sealedBlockCount: number
  lastDeltaChars: number
  lastFlushedChars: number
  lastParseMs: number
}

export interface MarkdownRuntimeState {
  sealedBlocks: MarkdownBlock[]
  openBlock: OpenMarkdownBlock | null
  metrics: MarkdownRuntimeMetrics
  mode: MarkdownRenderMode
  version: number
}

export type MarkdownRuntimeCommand =
  | { type: 'append'; text: string }
  | { type: 'reset'; text?: string }
  | { type: 'complete' }
  | { type: 'reconcile'; text: string }

export interface MarkdownParserStrategy {
  reset(text?: string): MarkdownRuntimeState
  append(state: MarkdownRuntimeState, delta: string): MarkdownRuntimeState
  complete(state: MarkdownRuntimeState): MarkdownRuntimeState
  reconcile(text: string): MarkdownRuntimeState
}

export type MarkdownRuntimeListener = () => void

export interface MarkdownRuntime {
  getSnapshot(): MarkdownRuntimeState
  subscribe(listener: MarkdownRuntimeListener): () => void
  dispatch(command: MarkdownRuntimeCommand): void
}
