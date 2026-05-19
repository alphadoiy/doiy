import {
  Children,
  memo,
  Profiler,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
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

interface ChatMarkdownRendererProps {
  text: string
  isStreaming: boolean
  characterFadeCharDelayMs?: number
  characterFadeDurationMs?: number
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
}: {
  block: MarkdownBlock | OpenMarkdownBlockState
  markdownComponents: Components
  messageStreaming: boolean
  partKey?: string
}) {
  const markdown = block.markdown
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

function AnimatedStreamingText({
  text,
  as = 'span',
  className,
  characterDelayMs = 36,
  fadeDurationMs = 280,
  onDrainDurationChange,
}: {
  text: string
  as?: 'p' | 'span'
  className?: string
  characterDelayMs?: number
  fadeDurationMs?: number
  onDrainDurationChange?: (durationMs: number) => void
}) {
  const graphemes = useMemo(() => segmentGraphemes(text), [text])
  const birthsRef = useRef<number[]>([])
  const textRef = useRef('')
  const now = typeof performance === 'undefined' ? Date.now() : performance.now()
  const fadeDuration = Math.max(80, fadeDurationMs)
  const charDelay = Math.max(8, characterDelayMs)

  if (textRef.current !== text) {
    if (!text.startsWith(textRef.current)) {
      birthsRef.current = []
    }

    if (birthsRef.current.length > graphemes.length) {
      birthsRef.current = birthsRef.current.slice(0, graphemes.length)
    }

    for (let index = birthsRef.current.length; index < graphemes.length; index++) {
      const previousBirth = index > 0 ? birthsRef.current[index - 1] : now - charDelay
      birthsRef.current[index] = Math.max(previousBirth + charDelay, now)
    }

    textRef.current = text
  }

  const drainDurationMs = Math.max(
    0,
    Math.ceil(Math.max(...birthsRef.current, now) - now + fadeDuration),
  )

  useEffect(() => {
    onDrainDurationChange?.(drainDurationMs)
  }, [drainDurationMs, onDrainDurationChange])

  const content = graphemes.map((grapheme, index) => {
    const birth = birthsRef.current[index]
    const elapsed = birth === undefined ? fadeDuration : now - birth
    const revealed = elapsed >= fadeDuration
    return (
      <span
        key={`${index}-${grapheme}`}
        className={revealed ? 'chat-streaming-char chat-streaming-char-revealed' : 'chat-streaming-char'}
        style={!revealed && elapsed !== 0 ? { animationDelay: `${-elapsed}ms` } : undefined}
      >
        {grapheme}
      </span>
    )
  })

  return as === 'p'
    ? <p className={className}>{content}</p>
    : <span className={className}>{content}</span>
}

function animateMarkdownChildren(
  children: ReactNode,
  options: {
    characterDelayMs?: number
    fadeDurationMs?: number
    onDrainDurationChange?: (durationMs: number) => void
  },
): ReactNode {
  return Children.map(children, (child) => {
    if (typeof child === 'string' || typeof child === 'number') {
      return (
        <AnimatedStreamingText
          text={String(child)}
          characterDelayMs={options.characterDelayMs}
          fadeDurationMs={options.fadeDurationMs}
          onDrainDurationChange={options.onDrainDurationChange}
        />
      )
    }

    return child
  })
}

function createAnimatedMarkdownComponents(
  base: Components,
  options: {
    characterDelayMs?: number
    fadeDurationMs?: number
    onDrainDurationChange?: (durationMs: number) => void
  },
): Components {
  const animate = (children: ReactNode) => animateMarkdownChildren(children, options)
  const render = (name: keyof Components, fallback: (children: ReactNode) => ReactNode) => {
    const Component = base[name] as ((props: any) => ReactNode) | undefined
    return (props: any) => {
      const nextProps = { ...props, children: animate(props.children as ReactNode) }
      return Component ? Component(nextProps) : fallback(nextProps.children as ReactNode)
    }
  }

  return {
    ...base,
    p: render('p', (children) => <p className="text-(--on-surface) leading-7 mb-3 last:mb-0">{children}</p>),
    strong: render('strong', (children) => <strong className="font-semibold text-(--on-surface)">{children}</strong>),
    em: render('em', (children) => <em className="italic">{children}</em>),
    a: render('a', (children) => <a>{children}</a>),
    li: render('li', (children) => (
      <li className="pl-1 leading-7 marker:text-(--on-surface-variant) [&>p]:mb-2 [&>p:first-child]:mt-0 [&>p:last-child]:mb-0">
        {children}
      </li>
    )),
    blockquote: render('blockquote', (children) => (
      <blockquote className="border-l-4 border-(--kb-accent) pl-3 my-3 text-(--on-surface-variant) italic">
        {children}
      </blockquote>
    )),
    th: render('th', (children) => (
      <th className="px-3 py-2 text-left font-semibold text-(--on-surface) border-r border-(--kb-border) last:border-r-0">
        {children}
      </th>
    )),
    td: render('td', (children) => (
      <td className="px-3 py-2 text-(--on-surface) border-r border-(--kb-border) last:border-r-0">{children}</td>
    )),
    h1: render('h1', (children) => <h1>{children}</h1>),
    h2: render('h2', (children) => <h2>{children}</h2>),
    h3: render('h3', (children) => <h3>{children}</h3>),
    h4: render('h4', (children) => <h4>{children}</h4>),
    h5: render('h5', (children) => <h5>{children}</h5>),
    h6: render('h6', (children) => <h6>{children}</h6>),
  }
}

function StreamingMarkdown({
  text,
  isStreaming,
  characterFadeCharDelayMs,
  characterFadeDurationMs,
  onCharacterDrainDurationChange,
  markdownComponents,
  partKey,
}: {
  text: string
  isStreaming: boolean
  characterFadeCharDelayMs?: number
  characterFadeDurationMs?: number
  onCharacterDrainDurationChange?: (durationMs: number) => void
  markdownComponents: Components
  partKey?: string
}) {
  const runtime = useMemo(
    () => streamingRenderEngine.getRuntime((partKey ?? '__anonymous__:markdown:0') as StreamPartKey),
    [partKey],
  )
  const animatedMarkdownComponents = useMemo(
    () => createAnimatedMarkdownComponents(markdownComponents, {
      characterDelayMs: characterFadeCharDelayMs,
      fadeDurationMs: characterFadeDurationMs,
      onDrainDurationChange: onCharacterDrainDurationChange,
    }),
    [characterFadeCharDelayMs, characterFadeDurationMs, markdownComponents, onCharacterDrainDurationChange],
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
            markdownComponents={animatedMarkdownComponents}
            messageStreaming={isStreaming}
            partKey={partKey}
          />
        ) : null}
      </div>
    </MarkdownProfiler>
  )
}

export default function ChatMarkdownRenderer({
  text,
  isStreaming,
  characterFadeCharDelayMs,
  characterFadeDurationMs,
  onVisualStreamingChange,
  partKey,
  options,
}: ChatMarkdownRendererProps) {
  const markdownComponents = useMemo(
    () => createChatMarkdownComponents(options),
    [options],
  )
  const wasStreamingRef = useRef(false)
  const drainDurationRef = useRef(0)
  const [isDraining, setIsDraining] = useState(false)
  const [drainRevision, setDrainRevision] = useState(0)
  const visualStreaming = isStreaming || isDraining

  const handleCharacterDrainDurationChange = useCallback((durationMs: number) => {
    if (durationMs <= drainDurationRef.current + 16) return

    drainDurationRef.current = durationMs
    setDrainRevision((value) => value + 1)
  }, [])

  useEffect(() => {
    if (isStreaming) {
      if (!wasStreamingRef.current) drainDurationRef.current = 0
      wasStreamingRef.current = true
      setIsDraining(false)
      return
    }

    if (!wasStreamingRef.current) return

    setIsDraining(true)
    const drainMs = Math.min(Math.max(drainDurationRef.current + 80, 160), 15_000)
    const timer = window.setTimeout(() => {
      wasStreamingRef.current = false
      setIsDraining(false)
    }, drainMs)

    return () => window.clearTimeout(timer)
  }, [drainRevision, isStreaming])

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
          text={text}
          isStreaming={visualStreaming}
          characterFadeCharDelayMs={characterFadeCharDelayMs}
          characterFadeDurationMs={characterFadeDurationMs}
          onCharacterDrainDurationChange={handleCharacterDrainDurationChange}
          markdownComponents={markdownComponents}
          partKey={partKey}
        />
      ) : (
        <FinalMarkdown text={text} markdownComponents={markdownComponents} messageStreaming={isStreaming} partKey={partKey} />
      )}
    </div>
  )
}
