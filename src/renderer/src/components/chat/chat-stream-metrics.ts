import type { ChatMessage } from '@/shared/ipc'

const WINDOW_SIZE = 30

import type {
  ChatMarkdownRenderMetric,
  ChatMarkdownRuntimeMetric,
} from './chat-markdown-telemetry'

export type MarkdownPerfEntry = ChatMarkdownRenderMetric

export type MarkdownRuntimePerfEntry = ChatMarkdownRuntimeMetric

export type WindowMetric = {
  samples: number
  totalSamples: number
  last: number
  avg: number
  max: number
}

export type IncrementalMarkdownPerf = {
  runtime: WindowMetric
  parser: WindowMetric
  message: WindowMetric
  open: WindowMetric
  final: WindowMetric
  finalInStream: WindowMetric
  lastDeltaChars: number
  lastRawChars: number
  lastOpenChars: number
  lastSealedBlocks: number
  lastPartKey: string
  lastPhase: string
  performanceMeasures: number
}

export type LongTaskStats = {
  count: number
  totalBlockingMs: number
  maxDurationMs: number
  lastDurationMs: number
}

export type StreamPhase = 'idle' | 'streaming' | 'draining' | 'final' | 'paused'

const emptyWindowMetric: WindowMetric = {
  samples: 0,
  totalSamples: 0,
  last: 0,
  avg: 0,
  max: 0,
}

const metricSamples = new WeakMap<WindowMetric, number[]>()

const emptyIncrementalMarkdownPerf: IncrementalMarkdownPerf = {
  runtime: emptyWindowMetric,
  parser: emptyWindowMetric,
  message: emptyWindowMetric,
  open: emptyWindowMetric,
  final: emptyWindowMetric,
  finalInStream: emptyWindowMetric,
  lastDeltaChars: 0,
  lastRawChars: 0,
  lastOpenChars: 0,
  lastSealedBlocks: 0,
  lastPartKey: '-',
  lastPhase: '-',
  performanceMeasures: 0,
}

const emptyLongTaskStats: LongTaskStats = {
  count: 0,
  totalBlockingMs: 0,
  maxDurationMs: 0,
  lastDurationMs: 0,
}

function emptyPerf(): IncrementalMarkdownPerf {
  return {
    ...emptyIncrementalMarkdownPerf,
    runtime: emptyWindowMetric,
    parser: emptyWindowMetric,
    message: emptyWindowMetric,
    open: emptyWindowMetric,
    final: emptyWindowMetric,
    finalInStream: emptyWindowMetric,
  }
}

function nextWindowMetric(current: WindowMetric, value: number): WindowMetric {
  const samples = [...(metricSamples.get(current) ?? []), value].slice(-WINDOW_SIZE)
  const next = {
    samples: samples.length,
    totalSamples: current.totalSamples + 1,
    last: value,
    avg: samples.reduce((total, sample) => total + sample, 0) / samples.length,
    max: Math.max(current.max, value),
  }
  metricSamples.set(next, samples)
  return next
}

function nextRenderPerf(current: IncrementalMarkdownPerf, entry: MarkdownPerfEntry): IncrementalMarkdownPerf {
  const scope = entry.scope
  return {
    ...current,
    [scope]: nextWindowMetric(current[scope], entry.actualDuration),
    lastRawChars: scope === 'message' ? entry.textLength : current.lastRawChars,
    lastOpenChars: scope === 'open' ? entry.textLength : current.lastOpenChars,
    lastPartKey: entry.partKey ?? current.lastPartKey,
    lastPhase: `${scope}:${entry.phase}`,
  }
}

function nextRuntimePerf(
  current: IncrementalMarkdownPerf,
  entry: MarkdownRuntimePerfEntry,
): IncrementalMarkdownPerf {
  return {
    ...current,
    runtime: nextWindowMetric(current.runtime, entry.measures.runtimeMs),
    parser: nextWindowMetric(current.parser, entry.measures.parserMs),
    lastDeltaChars: entry.deltaChars,
    lastRawChars: entry.rawLength,
    lastOpenChars: entry.openBlockChars,
    lastSealedBlocks: entry.sealedBlockCount,
    lastPartKey: entry.partKey ?? current.lastPartKey,
    lastPhase: `runtime:${entry.mode}`,
  }
}

function nextPerformanceMeasureCount(current: IncrementalMarkdownPerf, count: number): IncrementalMarkdownPerf {
  return {
    ...current,
    performanceMeasures: current.performanceMeasures + count,
  }
}

function formatMs(value: number): string {
  return `${value.toFixed(value >= 10 ? 1 : 2)}ms`
}

function scriptTextLength(items: Array<{ kind: string; text?: string }>, limit: number): number {
  return items.slice(0, limit).reduce((total, item) => {
    if (item.kind !== 'delta' || typeof item.text !== 'string') return total
    return total + item.text.length
  }, 0)
}

function renderedTextLength(messages: ChatMessage[]): number {
  return messages.reduce((messageTotal, message) => {
    return messageTotal + message.parts.reduce((partTotal, part) => {
      if (part.type !== 'text' && part.type !== 'thinking') return partTotal
      return partTotal + part.text.length
    }, 0)
  }, 0)
}

function toolCounts(messages: ChatMessage[]): { running: number; done: number; error: number } {
  return messages.reduce((counts, message) => {
    for (const part of message.parts) {
      if (part.type !== 'tool') continue
      counts[part.status] += 1
    }
    return counts
  }, { running: 0, done: 0, error: 0 })
}

function createStreamPhase(options: {
  started: boolean
  isSending: boolean
  isComplete: boolean
  backlog: number
}): StreamPhase {
  const { started, isSending, isComplete, backlog } = options
  if (!started) return 'idle'
  if (isSending && backlog > 0) return 'draining'
  if (isSending) return 'streaming'
  if (isComplete) return 'final'
  return 'paused'
}

export {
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
}
