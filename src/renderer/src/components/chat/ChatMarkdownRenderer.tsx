import { memo, Profiler, useEffect, useMemo, useSyncExternalStore } from 'react'
import ReactMarkdown from 'react-markdown'
import type { Components } from 'react-markdown'
import type { MarkdownBlock } from '../markdown-runtime'
import { wikiRemarkPlugins } from '../markdown/wiki-links'
import { streamingRenderEngine, type StreamPartKey } from '../streaming-render/engine/streamingRenderEngine'
import type { ChatMarkdownComponentOptions } from './chat-markdown'
import { createChatMarkdownComponents } from './chat-markdown'
import { getSink, renderScope } from './chat-markdown-telemetry'

interface ChatMarkdownRendererProps {
  text: string
  isStreaming: boolean
  partKey?: string
  options?: ChatMarkdownComponentOptions
}

function MarkdownProfiler({
  children,
  textLength,
  id = 'chat-markdown',
  scope = 'open-block',
  messageStreaming,
  partKey,
}: {
  children: React.ReactNode
  textLength: number
  id?: string
  scope?: 'open-block' | 'final'
  messageStreaming?: boolean
  partKey?: string
}) {
  return (
    <Profiler
      id={id}
      onRender={(profileId, phase, actualDuration, baseDuration, startTime, commitTime) => {
        getSink()?.onRender?.({
          id: profileId,
          phase,
          actualDuration,
          baseDuration,
          startTime,
          commitTime,
          textLength,
          scope: renderScope({ id: profileId, scope, messageStreaming }),
          messageStreaming,
          partKey,
        })
      }}
    >
      {children}
    </Profiler>
  )
}

function FinalMarkdown({
  text,
  markdownComponents,
  messageStreaming,
  partKey,
}: {
  text: string
  markdownComponents: Components
  messageStreaming: boolean
  partKey?: string
}) {
  return (
    <MarkdownProfiler
      id="chat-markdown-final"
      textLength={text.length}
      scope="final"
      messageStreaming={messageStreaming}
      partKey={partKey}
    >
      <ReactMarkdown remarkPlugins={wikiRemarkPlugins} components={markdownComponents}>
        {text}
      </ReactMarkdown>
    </MarkdownProfiler>
  )
}

const SealedMarkdownBlock = memo(function SealedMarkdownBlock({
  block,
  markdownComponents,
}: {
  block: MarkdownBlock
  markdownComponents: Components
}) {
  return (
    <ReactMarkdown remarkPlugins={wikiRemarkPlugins} components={markdownComponents}>
      {block.markdown}
    </ReactMarkdown>
  )
})

const SealedMarkdownBlocks = memo(function SealedMarkdownBlocks({
  blocks,
  markdownComponents,
}: {
  blocks: MarkdownBlock[]
  markdownComponents: Components
}) {
  return (
    <>
      {blocks.map((block) => (
        <SealedMarkdownBlock key={block.id} block={block} markdownComponents={markdownComponents} />
      ))}
    </>
  )
})

function OpenMarkdownBlock({
  markdown,
  markdownComponents,
  messageStreaming,
  partKey,
}: {
  markdown: string
  markdownComponents: Components
  messageStreaming: boolean
  partKey?: string
}) {
  if (!markdown.trim()) return null

  return (
    <MarkdownProfiler
      id="chat-markdown-open-block"
      textLength={markdown.length}
      messageStreaming={messageStreaming}
      partKey={partKey}
    >
      <ReactMarkdown remarkPlugins={wikiRemarkPlugins} components={markdownComponents}>
        {markdown}
      </ReactMarkdown>
    </MarkdownProfiler>
  )
}

function StreamingMarkdown({
  text,
  isStreaming,
  markdownComponents,
  partKey,
}: {
  text: string
  isStreaming: boolean
  markdownComponents: Components
  partKey?: string
}) {
  const runtime = useMemo(
    () => streamingRenderEngine.getRuntime((partKey ?? '__anonymous__:markdown:0') as StreamPartKey),
    [partKey],
  )
  const snapshot = useSyncExternalStore(runtime.subscribe, runtime.getSnapshot, runtime.getSnapshot)

  useEffect(() => {
    if (!partKey || !text) return

    // Reconcile if the engine has less data than the current text.
    // This handles remounts where the store continued receiving updates
    // while this component was unmounted.
    const { rawLength } = runtime.getSnapshot().metrics
    if (rawLength >= text.length) return

    streamingRenderEngine.dispatch({ type: 'reconcile', partKey: partKey as StreamPartKey, text })
  }, [partKey, runtime, text])

  const openMarkdown = snapshot.openBlock?.markdown ?? ''

  return (
    <MarkdownProfiler
      id="chat-markdown-streaming-message"
      textLength={snapshot.metrics.rawLength}
      messageStreaming={isStreaming}
      partKey={partKey}
    >
      <div className="contents" data-open-block-chars={snapshot.metrics.openBlockChars} data-sealed-blocks={snapshot.metrics.sealedBlockCount}>
        <SealedMarkdownBlocks blocks={snapshot.sealedBlocks} markdownComponents={markdownComponents} />
        {openMarkdown ? (
          <OpenMarkdownBlock
            markdown={openMarkdown}
            markdownComponents={markdownComponents}
            messageStreaming={isStreaming}
            partKey={partKey}
          />
        ) : null}
      </div>
    </MarkdownProfiler>
  )
}

export default function ChatMarkdownRenderer({ text, isStreaming, partKey, options }: ChatMarkdownRendererProps) {
  const markdownComponents = useMemo(
    () => createChatMarkdownComponents(options),
    [options],
  )

  if (!text && isStreaming) {
    return null
  }

  return (
    <div className="text-[14px] leading-7">
      {isStreaming ? (
        <StreamingMarkdown text={text} isStreaming={isStreaming} markdownComponents={markdownComponents} partKey={partKey} />
      ) : (
        <FinalMarkdown text={text} markdownComponents={markdownComponents} messageStreaming={isStreaming} partKey={partKey} />
      )}
    </div>
  )
}
