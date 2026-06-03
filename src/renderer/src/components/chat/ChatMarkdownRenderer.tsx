import {
  memo,
  Profiler,
  useEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
} from 'react'
import ReactMarkdown from 'react-markdown'
import type { Components } from 'react-markdown'
import type { MarkdownBlock, OpenMarkdownBlock as OpenMarkdownBlockState } from '../markdown-runtime'
import { wikiRemarkPlugins } from '../markdown/wiki-links'
import { streamingRenderEngine, type StreamPartKey } from '../streaming-render/engine/streamingRenderEngine'
import type { ChatMarkdownComponentOptions } from './chat-markdown'
import { createChatMarkdownComponents } from './chat-markdown'
import { getSink, renderScope } from './chat-markdown-telemetry'
import { segmentGraphemes } from './streaming-text'

const STREAM_ANIMATION_STAGGER_MS = 18
const STREAM_ANIMATION_DURATION_MS = 280
const STREAM_ANIMATION_MAX_DELAY_MS = 420
const SKIP_ANIMATION_TAGS = new Set(['pre', 'svg', 'math', 'annotation'])

type StreamAnimateState = {
  births: number[]
  partKey?: string
}

type HastText = {
  type: 'text'
  value: string
}

type HastElement = {
  type: 'element'
  tagName: string
  properties?: Record<string, unknown>
  children: HastNode[]
}

type HastRoot = {
  type: 'root'
  children: HastNode[]
}

type HastNode = HastText | HastElement | { type: string; [key: string]: unknown }

interface ChatMarkdownRendererProps {
  text: string
  isStreaming: boolean
  onVisualStreamingChange?: (isVisualStreaming: boolean) => void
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

function isElement(node: HastNode): node is HastElement {
  return node.type === 'element'
}

function isText(node: HastNode): node is HastText {
  return node.type === 'text'
}

function isInlineCode(node: HastElement, parentTagName?: string): boolean {
  return node.tagName === 'code' && parentTagName !== 'pre'
}

function mergeClassName(current: unknown, className: string): string {
  if (Array.isArray(current)) {
    return [...current, className].filter(Boolean).join(' ')
  }
  if (typeof current === 'string' && current.trim()) {
    return `${current} ${className}`
  }
  return className
}

function getNow(): number {
  return typeof performance === 'undefined' ? Date.now() : performance.now()
}

function resolveTokenBirth(state: StreamAnimateState, tokenIndex: number, now: number): number {
  const existing = state.births[tokenIndex - 1]
  if (existing !== undefined) return existing

  const previousBirth = tokenIndex > 1 ? state.births[tokenIndex - 2] : undefined
  const chainedBirth = previousBirth === undefined ? now : previousBirth + STREAM_ANIMATION_STAGGER_MS
  const birth = Math.min(now + STREAM_ANIMATION_MAX_DELAY_MS, Math.max(chainedBirth, now))
  state.births[tokenIndex - 1] = birth
  return birth
}

function getAnimationDelayMs(birth: number, now: number): number | null {
  const elapsed = now - birth
  if (elapsed >= STREAM_ANIMATION_DURATION_MS) return null
  return -elapsed
}

function markAnimatedElement(element: HastElement, delayMs: number): void {
  element.properties ??= {}
  element.properties.className = mergeClassName(element.properties.className, 'chat-stream-token')
  element.properties.style = {
    ...(typeof element.properties.style === 'object' && element.properties.style !== null ? element.properties.style : {}),
    '--chat-stream-token-delay': `${delayMs}ms`,
    '--chat-stream-token-duration': `${STREAM_ANIMATION_DURATION_MS}ms`,
  }
}

function createAnimatedTextElement(value: string, delayMs: number): HastElement {
  const element: HastElement = {
    type: 'element',
    tagName: 'span',
    properties: {
      className: 'chat-stream-token',
      style: {
        '--chat-stream-token-delay': `${delayMs}ms`,
        '--chat-stream-token-duration': `${STREAM_ANIMATION_DURATION_MS}ms`,
      },
    },
    children: [{ type: 'text', value }],
  }
  return element
}

function createStreamingAnimatePlugin(state: StreamAnimateState) {
  return function streamingAnimatePlugin() {
    return function transform(tree: HastRoot) {
      let tokenCount = 0
      const now = getNow()

      const visitChildren = (children: HastNode[], parentTagName?: string) => {
        for (let index = 0; index < children.length; index += 1) {
          const child = children[index]

          if (isText(child)) {
            const nextChildren: HastNode[] = []
            const graphemes = segmentGraphemes(child.value)

            for (const grapheme of graphemes) {
              if (!grapheme.trim()) {
                nextChildren.push({ type: 'text', value: grapheme })
                continue
              }

              tokenCount += 1
              const birth = resolveTokenBirth(state, tokenCount, now)
              const delayMs = getAnimationDelayMs(birth, now)
              nextChildren.push(delayMs === null ? { type: 'text', value: grapheme } : createAnimatedTextElement(grapheme, delayMs))
            }

            children.splice(index, 1, ...nextChildren)
            index += nextChildren.length - 1
            continue
          }

          if (!isElement(child)) continue
          if (SKIP_ANIMATION_TAGS.has(child.tagName)) continue

          if (isInlineCode(child, parentTagName)) {
            tokenCount += 1
            const birth = resolveTokenBirth(state, tokenCount, now)
            const delayMs = getAnimationDelayMs(birth, now)
            if (delayMs !== null) {
              markAnimatedElement(child, delayMs)
            }
            continue
          }

          visitChildren(child.children, child.tagName)
        }
      }

      visitChildren(tree.children)
      if (state.births.length > tokenCount) {
        state.births = state.births.slice(0, tokenCount)
      }
    }
  }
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
  block,
  markdownComponents,
  messageStreaming,
  partKey,
  streamAnimateState,
}: {
  block: MarkdownBlock | OpenMarkdownBlockState
  markdownComponents: Components
  messageStreaming: boolean
  partKey?: string
  streamAnimateState?: StreamAnimateState
}) {
  const markdown = block.markdown
  const rehypePlugins = useMemo<unknown[] | undefined>(() => {
    if (!streamAnimateState || !messageStreaming) return undefined
    return [createStreamingAnimatePlugin(streamAnimateState)]
  }, [messageStreaming, streamAnimateState])

  if (!markdown.trim()) return null

  return (
    <MarkdownProfiler
      id="chat-markdown-open-block"
      textLength={markdown.length}
      messageStreaming={messageStreaming}
      partKey={partKey}
    >
      <ReactMarkdown remarkPlugins={wikiRemarkPlugins} rehypePlugins={rehypePlugins as never} components={markdownComponents}>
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
  const streamAnimateState = useMemo<StreamAnimateState>(() => ({ births: [], partKey }), [partKey])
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

  const openBlock = snapshot.openBlock

  return (
    <MarkdownProfiler
      id="chat-markdown-streaming-message"
      textLength={snapshot.metrics.rawLength}
      messageStreaming={isStreaming}
      partKey={partKey}
    >
      <div className="contents" data-open-block-chars={snapshot.metrics.openBlockChars} data-sealed-blocks={snapshot.metrics.sealedBlockCount}>
        <SealedMarkdownBlocks blocks={snapshot.sealedBlocks} markdownComponents={markdownComponents} />
        {openBlock ? (
          <OpenMarkdownBlock
            block={openBlock}
            markdownComponents={markdownComponents}
            messageStreaming={isStreaming}
            partKey={partKey}
            streamAnimateState={streamAnimateState}
          />
        ) : null}
      </div>
    </MarkdownProfiler>
  )
}

export default function ChatMarkdownRenderer({
  text,
  isStreaming,
  onVisualStreamingChange,
  partKey,
  options,
}: ChatMarkdownRendererProps) {
  const markdownComponents = useMemo(
    () => createChatMarkdownComponents(options),
    [options],
  )
  const visualStreaming = isStreaming
  const hasStreamedRef = useRef(false)

  useEffect(() => {
    if (isStreaming) {
      hasStreamedRef.current = true
    }
  }, [isStreaming])

  useEffect(() => {
    onVisualStreamingChange?.(visualStreaming)
  }, [onVisualStreamingChange, visualStreaming])

  if (!text && visualStreaming) {
    return null
  }

  const useStreamingRuntime = visualStreaming || hasStreamedRef.current

  return (
    <div className="text-[14px] leading-7">
      {useStreamingRuntime ? (
        <StreamingMarkdown
          text={text}
          isStreaming={visualStreaming}
          markdownComponents={markdownComponents}
          partKey={partKey}
        />
      ) : (
        <FinalMarkdown text={text} markdownComponents={markdownComponents} messageStreaming={isStreaming} partKey={partKey} />
      )}
    </div>
  )
}
