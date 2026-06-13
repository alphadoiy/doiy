import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Activity, CheckCircle2, FileText, Pause, Play, RotateCcw, SkipForward } from 'lucide-react'
import type { ChatMessagePart, ChatStreamEvent, ChatStreamEventKind, ChatStreamEventPayloadMap, PiAgentStreamEvent, WorkbenchApi } from '@/shared/ipc'
import { createAssistantTextDeltaMutation, reduceChatMessageParts } from '@/shared/chatStreamReducer'
import { useShallow } from 'zustand/react/shallow'
import {
  selectChatIsSending,
  selectCurrentChatMessageIds,
  selectCurrentChatMessages,
  useChatStore,
} from '../../store/useChatStore'
import MessageList from './MessageList'
import { useChatStreamBuffer } from './useChatStreamBuffer'
import { createStreamAnalyzer } from './chat-stream-analyzer'
import { DebugButton, MetricTile } from './chat-stream-controls'
import {
  completedAssistantMessage,
  defaultScenario,
  emptyAssistantMessage,
  fadeInScenario,
  finalOnlyScenario,
  longScenario,
  makeHistoryMessages,
  session,
  userMessage,
  streamId,
  assistantMessageId,
  type StreamScenario,
} from './chat-stream-fixtures'
import {
  createStreamPhase,
  emptyLongTaskStats,
  emptyPerf,
  formatMs,
  nextRenderPerf,
  nextPerformanceMeasureCount,
  nextRuntimePerf,
  renderedTextLength,
  scriptTextLength,
  toolCounts,
  type IncrementalMarkdownPerf,
  type LongTaskStats,
  type MarkdownPerfEntry,
  type MarkdownRuntimePerfEntry,
  type StreamPhase,
} from './chat-stream-metrics'

type VirtualMode = 'auto' | 'on' | 'off'

function resetChatDebugStore(historyCount = 0) {
  const historyMessages = makeHistoryMessages(historyCount)

  useChatStore.setState({
    sessions: [session],
    currentSessionId: session.id,
    messagesBySession: historyMessages.length > 0 ? { [session.id]: historyMessages } : {},
    activeStream: null,
    streamingMessageIds: {},
    isSending: false,
    isLoadingSessions: false,
    isLoadingMessages: false,
    error: null,
  })
}

function makeStreamEvent<K extends ChatStreamEventKind>(
  kind: K,
  seq: number,
  stage: ChatStreamEvent<K>['stage'],
  payload: ChatStreamEventPayloadMap[K],
): ChatStreamEvent<K> {
  return {
    eventId: `ladle-${seq}`,
    streamId,
    sessionId: session.id,
    messageId: assistantMessageId,
    seq,
    stage,
    kind,
    version: 1,
    timestamp: Date.now() + seq,
    payload,
  }
}

function useLadleChatStreamBridge() {
  const handlersRef = useRef(new Set<(event: ChatStreamEvent) => void>())
  const previousApiRef = useRef<WorkbenchApi | undefined>(undefined)

  useEffect(() => {
    const handlers = handlersRef.current
    previousApiRef.current = window.workbench
    window.workbench = {
      ...(previousApiRef.current ?? {}),
      onChatStreamEvent: (handler) => {
        handlers.add(handler)
        return () => handlers.delete(handler)
      },
    } as WorkbenchApi

    return () => {
      window.workbench = previousApiRef.current
      handlers.clear()
    }
  }, [])

  return useCallback((event: ChatStreamEvent) => {
    handlersRef.current.forEach((handler) => handler(event))
  }, [])
}

function StreamDebuggerRuntime({
  historyCount = 0,
  onResetRuntime,
  scenario,
  tickMs,
  virtualMode = 'auto',
}: {
  historyCount?: number
  onResetRuntime: () => void
  scenario: StreamScenario
  tickMs?: number
  virtualMode?: VirtualMode
}) {
  const emit = useLadleChatStreamBridge()
  useChatStreamBuffer()

  const messages = useChatStore(selectCurrentChatMessages)
  const messageIds = useChatStore(useShallow(selectCurrentChatMessageIds))
  const isSending = useChatStore(selectChatIsSending)
  const [started, setStarted] = useState(false)
  const [running, setRunning] = useState(false)
  const [scriptIndex, setScriptIndex] = useState(0)
  const [elapsedMs, setElapsedMs] = useState(0)
  const [currentCharsPerSecond, setCurrentCharsPerSecond] = useState(0)
  const [markdownPerf, setMarkdownPerf] = useState<IncrementalMarkdownPerf>(() => emptyPerf())
  const [longTasks, setLongTasks] = useState<LongTaskStats>(emptyLongTaskStats)
  const seqRef = useRef(0)
  const startedAtRef = useRef<number | null>(null)
  const renderCountRef = useRef(0)
  const storeUpdateCountRef = useRef(0)
  const sampleRef = useRef({ time: 0, chars: 0 })
  const analyzerRef = useRef(createStreamAnalyzer())
  const scriptPartsRef = useRef<ChatMessagePart[]>([])
  renderCountRef.current += 1

  const isComplete = started && !isSending && scriptIndex >= scenario.script.length
  const effectiveTickMs = tickMs ?? scenario.tickMs
  const useVirtualizedList = virtualMode === 'on' || (virtualMode === 'auto' && messageIds.length > 80)
  const activeStream = useChatStore((s) => s.activeStream)
  const keepMountedMessageIds = useMemo(
    () => activeStream?.sessionId === session.id ? [activeStream.messageId] : undefined,
    [activeStream],
  )

  useEffect(() => {
    const analyzer = analyzerRef.current
    resetChatDebugStore(historyCount)
    return () => {
      analyzer.reset()
      resetChatDebugStore()
    }
  }, [historyCount])

  useEffect(() => {
    const target = window as Window & {
      __chatMarkdownPerf?: {
        onRender?: (entry: MarkdownPerfEntry) => void
        onRuntime?: (entry: MarkdownRuntimePerfEntry) => void
      }
    }
    const previous = target.__chatMarkdownPerf
    target.__chatMarkdownPerf = {
      onRender: (entry) => {
        analyzerRef.current.observeRender(entry)
        setMarkdownPerf((current) => nextRenderPerf(current, entry))
      },
      onRuntime: (entry) => {
        analyzerRef.current.observeRuntime(entry)
        setMarkdownPerf((current) => nextRuntimePerf(current, entry))
      },
    }

    return () => {
      target.__chatMarkdownPerf = previous
    }
  }, [])

  useEffect(() => {
    if (!('PerformanceObserver' in window)) return

    let observer: PerformanceObserver | null = null
    let measureObserver: PerformanceObserver | null = null
    try {
      observer = new PerformanceObserver((list) => {
        setLongTasks((current) => {
          let next = current
          for (const entry of list.getEntries()) {
            const duration = entry.duration
            next = {
              count: next.count + 1,
              totalBlockingMs: next.totalBlockingMs + Math.max(duration - 50, 0),
              maxDurationMs: Math.max(next.maxDurationMs, duration),
              lastDurationMs: duration,
            }
          }
          return next
        })
      })
      observer.observe({ type: 'longtask', buffered: false })

      measureObserver = new PerformanceObserver((list) => {
        const markdownMeasures = list.getEntries().filter((entry) => entry.name.startsWith('chat.markdown.'))
        if (markdownMeasures.length > 0) {
          setMarkdownPerf((current) => nextPerformanceMeasureCount(current, markdownMeasures.length))
        }
      })
      measureObserver.observe({ type: 'measure', buffered: false })
    } catch {
      observer = null
      measureObserver = null
    }

    return () => {
      observer?.disconnect()
      measureObserver?.disconnect()
    }
  }, [])

  const nextSeq = useCallback(() => {
    seqRef.current += 1
    return seqRef.current
  }, [])

  const emitEvent = useCallback(<K extends ChatStreamEventKind>(
    kind: K,
    stage: ChatStreamEvent<K>['stage'],
    payload: ChatStreamEventPayloadMap[K],
  ) => {
    emit(makeStreamEvent(kind, nextSeq(), stage, payload))
  }, [emit, nextSeq])

  const emitStarted = useCallback(() => {
    emitEvent('chat.stream.started', 'start', {
      session,
      userMessage,
      assistantMessage: emptyAssistantMessage,
    })
  }, [emitEvent])

  const emitCompleted = useCallback(() => {
    emitEvent('chat.stream.completed', 'complete', {
      message: {
        ...completedAssistantMessage,
        parts: scenario.finalParts,
        updatedAt: Date.now(),
      },
      finishReason: 'stop',
    })
  }, [emitEvent, scenario.finalParts])

  const dispatchScriptItem = useCallback((item: StreamScenario['script'][number]) => {
    if (item.kind === 'delta') {
      const mutation = createAssistantTextDeltaMutation(scriptPartsRef.current, {
        partType: item.partType,
        delta: item.text,
      })
      scriptPartsRef.current = reduceChatMessageParts(scriptPartsRef.current, {
        type: 'assistant-text-delta',
        delta: mutation,
      }).parts
      const event: PiAgentStreamEvent = {
        type: 'message_update',
        message: {
          role: 'assistant',
          content: [{ type: item.partType, text: item.text }],
          timestamp: Date.now(),
        },
        assistantMessageEvent: {
          type: item.partType === 'thinking' ? 'thinking_delta' : 'text_delta',
          delta: item.text,
        },
      }
      emitEvent('chat.pi.event', 'update', {
        event,
        mutations: [{
          type: 'assistant-text-delta',
          partId: mutation.partId,
          partType: mutation.partType,
          delta: mutation.delta,
        }],
      })
      return
    }

    scriptPartsRef.current = reduceChatMessageParts(scriptPartsRef.current, {
      type: 'tool-upsert',
      toolPart: item.part,
    }).parts
    const event: PiAgentStreamEvent = item.part.status === 'running'
      ? {
          type: 'tool_execution_start',
          args: item.part.input,
          toolCallId: item.part.toolCallId,
          toolName: item.part.toolName,
        }
      : {
          type: 'tool_execution_end',
          isError: item.part.status === 'error',
          result: item.part.output,
          toolCallId: item.part.toolCallId,
          toolName: item.part.toolName,
        }
    emitEvent('chat.pi.event', 'update', {
      event,
      mutations: [{
        type: 'tool-upsert',
        toolPart: item.part,
      }],
    })
  }, [emitEvent])

  const resetRuntimeState = useCallback((options: {
    running: boolean
    sampleTime: number
    started: boolean
    startedAt: number | null
  }) => {
    seqRef.current = 0
    scriptPartsRef.current = []
    storeUpdateCountRef.current = 0
    analyzerRef.current.reset()
    renderCountRef.current = 0
    startedAtRef.current = options.startedAt
    sampleRef.current = { time: options.sampleTime, chars: 0 }
    setCurrentCharsPerSecond(0)
    setMarkdownPerf(emptyPerf())
    setLongTasks(emptyLongTaskStats)
    setElapsedMs(0)
    setScriptIndex(0)
    setStarted(options.started)
    setRunning(options.running)
  }, [])

  const handleStart = useCallback(() => {
    resetChatDebugStore(historyCount)
    const now = performance.now()
    resetRuntimeState({
      running: true,
      sampleTime: now,
      started: true,
      startedAt: now,
    })
    emitStarted()
  }, [emitStarted, historyCount, resetRuntimeState])

  const handleReset = useCallback(() => {
    resetChatDebugStore(historyCount)
    resetRuntimeState({
      running: false,
      sampleTime: 0,
      started: false,
      startedAt: null,
    })
    onResetRuntime()
  }, [historyCount, onResetRuntime, resetRuntimeState])

  const handleComplete = useCallback(() => {
    if (!started) {
      resetChatDebugStore()
      seqRef.current = 0
      startedAtRef.current = performance.now()
      emitStarted()
      setStarted(true)
    }

    for (const item of scenario.script.slice(scriptIndex)) {
      dispatchScriptItem(item)
    }
    setScriptIndex(scenario.script.length)
    setRunning(false)
    emitCompleted()
  }, [dispatchScriptItem, emitCompleted, emitStarted, scenario.script, scriptIndex, started])

  useEffect(() => {
    if (!running || !started) return

    if (scriptIndex >= scenario.script.length) {
      setRunning(false)
      emitCompleted()
      return
    }

    const timer = window.setTimeout(() => {
      dispatchScriptItem(scenario.script[scriptIndex])
      setScriptIndex((value) => value + 1)
    }, effectiveTickMs)

    return () => window.clearTimeout(timer)
  }, [dispatchScriptItem, effectiveTickMs, emitCompleted, running, scenario.script, scriptIndex, started])

  useEffect(() => {
    if (!started || startedAtRef.current === null) return

    const updateElapsed = () => {
      if (startedAtRef.current !== null) {
        setElapsedMs(performance.now() - startedAtRef.current)
      }
    }
    updateElapsed()

    if (!running && !isSending) return

    const timer = window.setInterval(updateElapsed, 120)
    return () => window.clearInterval(timer)
  }, [isSending, running, started])

  useEffect(() => {
    if (!started) return
    storeUpdateCountRef.current += 1
  }, [messages, started])

  useEffect(() => {
    if (!started) return

    const renderedChars = renderedTextLength(messages.filter((message) => message.role === 'assistant'))
    const now = performance.now()
    const previous = sampleRef.current
    const elapsed = Math.max((now - previous.time) / 1000, 0.001)
    const nextRate = Math.max(Math.round((renderedChars - previous.chars) / elapsed), 0)
    setCurrentCharsPerSecond(nextRate)
    sampleRef.current = { time: now, chars: renderedChars }
  }, [messages, started])

  const statusText = useMemo(() => {
    if (!started) return '等待开始'
    if (running) return '真实事件流输出中'
    if (isComplete) return '已完成'
    return '已暂停'
  }, [isComplete, running, started])

  const metrics = useMemo(() => {
    const renderedChars = renderedTextLength(messages.filter((message) => message.role === 'assistant'))
    const emittedChars = scriptTextLength(scenario.script as Array<{ kind: string; text?: string }>, scriptIndex)
    const targetChars = scriptTextLength(scenario.script as Array<{ kind: string; text?: string }>, scenario.script.length)
    const elapsedSeconds = Math.max(elapsedMs / 1000, 0.001)
    const counts = toolCounts(messages)

    return {
      renderedChars,
      emittedChars,
      targetChars,
      progress: targetChars > 0 ? Math.round((renderedChars / targetChars) * 100) : 0,
      backlog: Math.max(emittedChars - renderedChars, 0),
      charsPerSecond: Math.round(renderedChars / elapsedSeconds),
      elapsedLabel: `${(elapsedMs / 1000).toFixed(1)}s`,
      toolsLabel: `${counts.running}/${counts.done}/${counts.error}`,
      parts: messages.reduce((total, message) => total + message.parts.length, 0),
      toolParts: counts.running + counts.done + counts.error,
      totalMessages: messages.length,
    }
  }, [elapsedMs, messages, scenario.script, scriptIndex])

  const streamPhase: StreamPhase = useMemo(() => createStreamPhase({
    started,
    isSending,
    isComplete,
    backlog: metrics.backlog,
  }), [started, isSending, isComplete, metrics.backlog])

  const handleLogFullReport = useCallback(() => {
    analyzerRef.current.logFullReport({
      scenario: scenario.title,
      started,
      running,
      isComplete,
      scriptIndex,
      scriptTotal: scenario.script.length,
      elapsedMs,
      streamPhase,
      metrics,
      markdownPerf,
      longTasks,
      messageRenders: renderCountRef.current,
      storeUpdates: storeUpdateCountRef.current,
    })
  }, [
    elapsedMs,
    isComplete,
    longTasks,
    markdownPerf,
    metrics,
    running,
    scenario.script.length,
    scenario.title,
    scriptIndex,
    started,
    streamPhase,
  ])

  useEffect(() => {
    if (!started) return
    analyzerRef.current.updateContext({
      longTasks,
      backlog: metrics.backlog,
      streamPhase,
    })
  }, [longTasks, metrics.backlog, started, streamPhase])

  return (
    <div className="grid w-full max-w-[900px] gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-(--kb-border) bg-(--surface-container) px-3 py-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="rounded-full bg-(--kb-card) px-2 py-1 text-[11px] font-semibold text-(--on-surface-variant)">
            event {scriptIndex}/{scenario.script.length}
          </span>
          <span className="truncate text-[12px] text-(--outline-variant)">{statusText}</span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <DebugButton icon={<Play size={13} strokeWidth={2} />} onClick={handleStart} disabled={running}>
            开始
          </DebugButton>
          <DebugButton
            icon={<Pause size={13} strokeWidth={2} />}
            onClick={() => setRunning((value) => !value)}
            disabled={!started || isComplete}
          >
            {running ? '暂停' : '继续'}
          </DebugButton>
          <DebugButton
            icon={<SkipForward size={13} strokeWidth={2} />}
            onClick={handleComplete}
            disabled={isComplete}
          >
            完成
          </DebugButton>
          <DebugButton icon={<RotateCcw size={13} strokeWidth={2} />} onClick={handleReset}>
            重置
          </DebugButton>
          <DebugButton icon={<FileText size={13} strokeWidth={2} />} onClick={handleLogFullReport} disabled={!started}>
            完整日志
          </DebugButton>
        </div>
      </div>

      <div className="rounded-lg border border-(--kb-border) bg-(--surface-container) p-3">
        <div className="mb-2 flex items-center gap-2 text-[12px] font-semibold text-(--on-surface)">
          <Activity size={14} strokeWidth={2} />
          性能指标
        </div>
        <div className="grid grid-cols-[repeat(auto-fit,minmax(112px,1fr))] gap-2">
          <MetricTile label="Delta chars" value={markdownPerf.lastDeltaChars} hint={`raw ${markdownPerf.lastRawChars}`} />
          <MetricTile label="Open chars" value={markdownPerf.lastOpenChars} hint={`${markdownPerf.lastSealedBlocks} sealed blocks`} />
          <MetricTile label="Runtime last" value={formatMs(markdownPerf.runtime.last)} hint={`avg ${formatMs(markdownPerf.runtime.avg)} / ${markdownPerf.runtime.samples} recent`} />
          <MetricTile label="Parser last" value={formatMs(markdownPerf.parser.last)} hint={`avg ${formatMs(markdownPerf.parser.avg)}`} />
          <MetricTile label="Message commit" value={formatMs(markdownPerf.message.last)} hint={`avg ${formatMs(markdownPerf.message.avg)}`} />
          <MetricTile label="Open commit" value={formatMs(markdownPerf.open.last)} hint={`avg ${formatMs(markdownPerf.open.avg)}`} />
          <MetricTile label="Final commits" value={markdownPerf.final.totalSamples} hint={`last ${formatMs(markdownPerf.final.last)}`} />
          <MetricTile label="Final in stream" value={markdownPerf.finalInStream.totalSamples} hint={formatMs(markdownPerf.finalInStream.last)} />
          <MetricTile label="Stream phase" value={streamPhase} hint={isSending ? 'isSending true' : 'isSending false'} />
          <MetricTile label="Pending backlog" value={metrics.backlog} hint={`${metrics.emittedChars}/${metrics.renderedChars} emitted/rendered`} />
          <MetricTile label="Long tasks" value={longTasks.count} hint={`max ${formatMs(longTasks.maxDurationMs)}`} />
          <MetricTile label="Blocking time" value={formatMs(longTasks.totalBlockingMs)} hint={`last ${formatMs(longTasks.lastDurationMs)}`} />
          <MetricTile label="Message renders" value={renderCountRef.current} hint={`${storeUpdateCountRef.current} store updates`} />
          <MetricTile label="Last sample" value={markdownPerf.lastPhase} hint={markdownPerf.lastPartKey} />
          <MetricTile label="Perf measures" value={markdownPerf.performanceMeasures} hint="PerformanceObserver" />
          <MetricTile label="Perf log" value={started ? 'on' : 'off'} hint="console.info" />
          <MetricTile label="Stream rate" value={`${currentCharsPerSecond}/s`} hint={`${metrics.charsPerSecond} chars/s avg`} />
          <MetricTile label="List mode" value={useVirtualizedList ? 'virtual' : 'plain'} hint={`${messageIds.length} messages / ${virtualMode}`} />
          <MetricTile label="Keep mounted" value={keepMountedMessageIds?.length ?? 0} hint={activeStream?.messageId ?? 'none'} />
          <MetricTile label="Char fade" value="open block tokens" hint="new tokens only" />
          <MetricTile label="Tick" value={`${effectiveTickMs}ms`} hint="script event interval" />
          <MetricTile label="History seed" value={historyCount} hint={`${metrics.totalMessages} rendered records`} />
        </div>
      </div>

      <div className="min-h-[560px] overflow-hidden rounded-xl border border-(--kb-border) bg-(--surface)">
        <div className="border-b border-(--kb-border) px-4 py-3">
          <div className="flex items-center gap-2 text-[13px] font-semibold text-(--on-surface)">
            <CheckCircle2 size={15} strokeWidth={2} />
            {scenario.title}
          </div>
        </div>
        <div className={useVirtualizedList ? 'h-[500px] px-6 py-5' : 'chat-messages-scroll doiy-scrollbar-stable h-[500px] overflow-y-auto px-6 py-5'}>
          {messages.length > 0 ? (
            <MessageList
              sessionId={session.id}
              messageIds={messageIds}
              virtualized={useVirtualizedList}
              keepMountedMessageIds={keepMountedMessageIds}
            />
          ) : (
            <div className="flex h-full items-center justify-center text-[13px] text-(--outline-variant)">
              点击开始以模拟真实 chat stream 事件
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

export { StreamDebuggerRuntime, defaultScenario, fadeInScenario, finalOnlyScenario, longScenario, resetChatDebugStore, type VirtualMode }
