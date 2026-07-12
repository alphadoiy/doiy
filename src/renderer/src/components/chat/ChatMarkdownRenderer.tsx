import {
  memo,
  Profiler,
  useEffect,
  useMemo,
  useState,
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
const STREAM_ANIMATION_SETTLE_MS = 1000
const STREAM_ANIMATION_MAX_DELAY_MS = STREAM_ANIMATION_DURATION_MS
const SKIP_ANIMATION_TAGS = new Set(['pre', 'table', 'svg', 'math', 'annotation'])

type StreamAnimateState = {
  blockKey?: string
  births: number[]
  committedTokenCount: number
  partKey?: string
  renderedTokenCount: number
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

type StreamTokenAnimation =
  | { kind: 'active'; delayMs: number }
  | { kind: 'revealed' }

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

function hasClassName(node: HastElement, className: string): boolean {
  const current = node.properties?.className
  if (Array.isArray(current)) {
    return current.some((value) => String(value).includes(className))
  }
  if (typeof current === 'string') {
    return current.includes(className)
  }
  return false
}

function getNow(): number {
  return typeof performance === 'undefined' ? Date.now() : performance.now()
}

function resolveTokenAnimation(state: StreamAnimateState, tokenIndex: number, now: number): StreamTokenAnimation {
  const existing = state.births[tokenIndex - 1]
  if (existing !== undefined) {
    const delayMs = getAnimationDelayMs(existing, now)
    return delayMs === null ? { kind: 'revealed' } : { kind: 'active', delayMs }
  }

  if (tokenIndex <= state.committedTokenCount) {
    return { kind: 'revealed' }
  }

  const previousBirth = tokenIndex > state.committedTokenCount + 1 ? state.births[tokenIndex - 2] : undefined
  const chainedBirth = previousBirth === undefined ? now : previousBirth + STREAM_ANIMATION_STAGGER_MS
  const birth = Math.min(now + STREAM_ANIMATION_MAX_DELAY_MS, Math.max(chainedBirth, now))
  state.births[tokenIndex - 1] = birth
  const delayMs = getAnimationDelayMs(birth, now)
  return delayMs === null ? { kind: 'revealed' } : { kind: 'active', delayMs }
}

function getAnimationDelayMs(birth: number, now: number): number | null {
  const elapsed = now - birth
  if (elapsed >= STREAM_ANIMATION_DURATION_MS) return null
  return -elapsed
}

function createStreamTextElement(value: string, animation: StreamTokenAnimation): HastElement {
  const isActive = animation.kind === 'active'
  const element: HastElement = {
    type: 'element',
    tagName: 'span',
    properties: {
      className: isActive ? 'chat-stream-token' : 'chat-stream-token chat-stream-token-revealed',
    },
    children: [{ type: 'text', value }],
  }
  if (isActive && animation.delayMs !== 0) {
    element.properties = {
      ...element.properties,
      style: {
        '--chat-stream-token-delay': `${animation.delayMs}ms`,
        '--chat-stream-token-duration': `${STREAM_ANIMATION_DURATION_MS}ms`,
      },
    }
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
              tokenCount += 1
              nextChildren.push(createStreamTextElement(grapheme, resolveTokenAnimation(state, tokenCount, now)))
            }

            children.splice(index, 1, ...nextChildren)
            index += nextChildren.length - 1
            continue
          }

          if (!isElement(child)) continue
          if (child.tagName === 'code' && parentTagName === 'pre') continue
          if (SKIP_ANIMATION_TAGS.has(child.tagName) || hasClassName(child, 'katex')) continue

          visitChildren(child.children, child.tagName)
        }
      }

      visitChildren(tree.children)
      if (state.births.length > tokenCount) {
        state.births = state.births.slice(0, tokenCount)
      }
      state.renderedTokenCount = tokenCount
    }
  }
}

function syncAnimateStateBlock(state: StreamAnimateState, blockKey: string | undefined): void {
  if (!blockKey || state.blockKey === blockKey) return
  state.blockKey = blockKey
  state.births = []
  state.committedTokenCount = 0
  state.renderedTokenCount = 0
}

function useDelayedVisualStreaming(isStreaming: boolean): boolean {
  const [visualStreaming, setVisualStreaming] = useState(isStreaming)

  useEffect(() => {
    if (isStreaming) {
      setVisualStreaming(true)
      return
    }

    if (!visualStreaming) return

    const timer = setTimeout(() => {
      setVisualStreaming(false)
    }, STREAM_ANIMATION_SETTLE_MS)

    return () => clearTimeout(timer)
  }, [isStreaming, visualStreaming])

  return visualStreaming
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
  fallbackText,
  isActiveStreaming,
  isStreaming,
  markdownComponents,
  partKey,
}: {
  fallbackText: string
  isActiveStreaming: boolean
  isStreaming: boolean
  markdownComponents: Components
  partKey?: string
}) {
  const runtime = useMemo(
    () => streamingRenderEngine.getRuntime((partKey ?? '__anonymous__:markdown:0') as StreamPartKey),
    [partKey],
  )
  const streamAnimateState = useMemo<StreamAnimateState>(() => ({
    blockKey: undefined,
    births: [],
    committedTokenCount: 0,
    partKey,
    renderedTokenCount: 0,
  }), [partKey])
  const snapshot = useSyncExternalStore(runtime.subscribe, runtime.getSnapshot, runtime.getSnapshot)

  useEffect(() => {
    streamAnimateState.committedTokenCount = streamAnimateState.renderedTokenCount
  }, [snapshot.version, streamAnimateState])

  const openBlock = snapshot.openBlock
  const finalTailBlock = isStreaming && snapshot.mode === 'final' && !openBlock
    ? snapshot.sealedBlocks.at(-1)
    : undefined
  const animatedBlockKey = openBlock
    ? `block:${snapshot.metrics.sealedBlockCount + 1}`
    : finalTailBlock
      ? `block:${finalTailBlock.sequence}`
      : undefined
  syncAnimateStateBlock(streamAnimateState, animatedBlockKey)
  const sealedBlocks = finalTailBlock
    ? snapshot.sealedBlocks.slice(0, -1)
    : snapshot.sealedBlocks

  if (fallbackText.trim().length > 0 && fallbackText.length > snapshot.metrics.rawLength) {
    return (
      <FinalMarkdown
        text={fallbackText}
        markdownComponents={markdownComponents}
        messageStreaming={isActiveStreaming}
        partKey={partKey}
      />
    )
  }

  return (
    <MarkdownProfiler
      id="chat-markdown-streaming-message"
      textLength={snapshot.metrics.rawLength}
      messageStreaming={isStreaming}
      partKey={partKey}
    >
      <div className="contents" data-open-block-chars={snapshot.metrics.openBlockChars} data-sealed-blocks={snapshot.metrics.sealedBlockCount}>
        <SealedMarkdownBlocks blocks={sealedBlocks} markdownComponents={markdownComponents} />
        {openBlock ? (
          <OpenMarkdownBlock
            block={openBlock}
            markdownComponents={markdownComponents}
            messageStreaming={isStreaming}
            partKey={partKey}
            streamAnimateState={streamAnimateState}
          />
        ) : finalTailBlock ? (
          <OpenMarkdownBlock
            block={finalTailBlock}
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
  const visualStreaming = useDelayedVisualStreaming(isStreaming)

  useEffect(() => {
    onVisualStreamingChange?.(visualStreaming)
  }, [onVisualStreamingChange, visualStreaming])

  if (!text && visualStreaming) {
    return null
  }

  return (
    <div className="text-[14px] leading-7">
      {visualStreaming ? (
        <StreamingMarkdown
          fallbackText={text}
          isActiveStreaming={isStreaming}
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
