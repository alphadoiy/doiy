export type ChatMarkdownMeasureName =
  | 'chat.markdown.runtime'
  | 'chat.markdown.parser'

export type ChatMarkdownRenderScope = 'message' | 'open' | 'final' | 'finalInStream'

export type ChatMarkdownRenderMetric = {
  id: string
  phase: 'mount' | 'update' | 'nested-update'
  actualDuration: number
  baseDuration: number
  startTime: number
  commitTime: number
  textLength: number
  scope: ChatMarkdownRenderScope
  messageStreaming?: boolean
  partKey?: string
}

export type ChatMarkdownRuntimeMetric = {
  partKey?: string
  mode: 'streaming' | 'final'
  deltaChars: number
  rawLength: number
  openBlockChars: number
  sealedBlockCount: number
  measures: {
    runtimeMs: number
    parserMs: number
  }
}

export type ChatMarkdownTelemetrySink = {
  onRender?: (entry: ChatMarkdownRenderMetric) => void
  onRuntime?: (entry: ChatMarkdownRuntimeMetric) => void
}

function getSink(): ChatMarkdownTelemetrySink | undefined {
  return (window as Window & { __chatMarkdownPerf?: ChatMarkdownTelemetrySink }).__chatMarkdownPerf
}

function renderScope(options: {
  id: string
  scope?: 'open-block' | 'final'
  messageStreaming?: boolean
}): ChatMarkdownRenderScope {
  if (options.scope === 'final' || options.id === 'chat-markdown-final') {
    return options.messageStreaming ? 'finalInStream' : 'final'
  }

  return options.id === 'chat-markdown-open-block' ? 'open' : 'message'
}

export {
  getSink,
  renderScope,
}
