import type {
  ChatMarkdownRenderMetric,
  ChatMarkdownRuntimeMetric,
} from './chat-markdown-telemetry'
import type {
  LongTaskStats,
  StreamPhase,
} from './chat-stream-metrics'

type StreamAnalyzerContext = {
  longTasks: LongTaskStats
  backlog: number
  streamPhase: StreamPhase
}

type AnalyzerSample = {
  rawChars: number
  openChars: number
  parserMs: number
  runtimeMs: number
  messageMs: number
  openMs: number
  finalInStream: number
  longTasks: number
  backlog: number
  phase: StreamPhase
}

const SAMPLE_LIMIT = 24
const FULL_SAMPLE_LIMIT = 1200
const LOG_INTERVAL_MS = 1600
const SLOPE_EPSILON_MS_PER_KB = 0.15

function slopePerKb(samples: AnalyzerSample[], xKey: keyof AnalyzerSample, yKey: keyof AnalyzerSample): number {
  const points = samples
    .map((sample) => ({ x: Number(sample[xKey]), y: Number(sample[yKey]) }))
    .filter((point) => Number.isFinite(point.x) && Number.isFinite(point.y))
  if (points.length < 6) return 0

  const meanX = points.reduce((total, point) => total + point.x, 0) / points.length
  const meanY = points.reduce((total, point) => total + point.y, 0) / points.length
  const variance = points.reduce((total, point) => total + ((point.x - meanX) ** 2), 0)
  if (variance === 0) return 0

  const covariance = points.reduce((total, point) => total + ((point.x - meanX) * (point.y - meanY)), 0)
  return (covariance / variance) * 1000
}

function maxMetric(samples: AnalyzerSample[], key: keyof AnalyzerSample): number {
  return samples.reduce((max, sample) => Math.max(max, Number(sample[key])), 0)
}

function analyze(samples: AnalyzerSample[]): string[] {
  const latest = samples[samples.length - 1]
  if (!latest) return []

  const issues: string[] = []
  const runtimeRawSlope = slopePerKb(samples, 'rawChars', 'runtimeMs')
  const parserOpenSlope = slopePerKb(samples, 'openChars', 'parserMs')
  const openCommitSlope = slopePerKb(samples, 'openChars', 'openMs')
  const messageRawSlope = slopePerKb(samples, 'rawChars', 'messageMs')
  const maxRuntimeMs = maxMetric(samples, 'runtimeMs')
  const maxParserMs = maxMetric(samples, 'parserMs')
  const maxOpenMs = maxMetric(samples, 'openMs')
  const maxMessageMs = maxMetric(samples, 'messageMs')
  const openGrowth = latest.openChars - samples[0].openChars
  const rawGrowth = latest.rawChars - samples[0].rawChars

  if (latest.finalInStream > 0) {
    issues.push(`final renderer committed while streaming (${latest.finalInStream})`)
  }

  if (runtimeRawSlope > SLOPE_EPSILON_MS_PER_KB && (maxRuntimeMs >= 0.75 || runtimeRawSlope >= 0.4)) {
    issues.push(`runtime cost tracks raw text (+${runtimeRawSlope.toFixed(2)}ms/1k raw chars)`)
  }

  if (parserOpenSlope > SLOPE_EPSILON_MS_PER_KB && maxParserMs >= 0.2) {
    issues.push(`parser cost tracks open block (+${parserOpenSlope.toFixed(2)}ms/1k open chars)`)
  }

  if (openCommitSlope > SLOPE_EPSILON_MS_PER_KB && maxOpenMs >= 0.2) {
    issues.push(`open commit cost tracks open block (+${openCommitSlope.toFixed(2)}ms/1k open chars)`)
  }

  if (messageRawSlope > SLOPE_EPSILON_MS_PER_KB && maxMessageMs >= 0.5 && rawGrowth > openGrowth * 1.5) {
    issues.push(`message commit cost tracks raw text (+${messageRawSlope.toFixed(2)}ms/1k raw chars)`)
  }

  if (latest.longTasks > samples[0].longTasks) {
    issues.push(`long tasks increased (${samples[0].longTasks} -> ${latest.longTasks})`)
  }

  if (latest.backlog > 1000 && latest.phase === 'draining') {
    issues.push(`stream backlog is high (${latest.backlog} chars)`)
  }

  if (issues.length === 0 && samples.length >= 6) {
    issues.push('incremental markdown metrics look stable in the current window')
  }

  return issues
}

function createRuntimeSample(entry: ChatMarkdownRuntimeMetric, context: StreamAnalyzerContext): AnalyzerSample {
  return {
    rawChars: entry.rawLength,
    openChars: entry.openBlockChars,
    parserMs: entry.measures.parserMs,
    runtimeMs: entry.measures.runtimeMs,
    messageMs: 0,
    openMs: 0,
    finalInStream: 0,
    longTasks: context.longTasks.count,
    backlog: context.backlog,
    phase: context.streamPhase,
  }
}

function createStreamAnalyzer() {
  let samples: AnalyzerSample[] = []
  let fullSamples: AnalyzerSample[] = []
  let latestSample: AnalyzerSample | null = null
  let finalInStreamCommits = 0
  let lastLogAt = 0
  let context: StreamAnalyzerContext = {
    longTasks: { count: 0, totalBlockingMs: 0, maxDurationMs: 0, lastDurationMs: 0 },
    backlog: 0,
    streamPhase: 'idle',
  }

  const logIfNeeded = () => {
    const sample = latestSample
    if (!sample) return

    const now = performance.now()
    if (now - lastLogAt < LOG_INTERVAL_MS || samples.length < 6) return
    lastLogAt = now

    const issues = analyze(samples)
    console.info('[chat-stream-perf]', {
      phase: sample.phase,
      rawChars: sample.rawChars,
      openChars: sample.openChars,
      parserMs: sample.parserMs,
      runtimeMs: sample.runtimeMs,
      messageMs: sample.messageMs,
      openMs: sample.openMs,
      backlog: sample.backlog,
      issues,
    })
  }

  return {
    reset() {
      samples = []
      fullSamples = []
      latestSample = null
      finalInStreamCommits = 0
      lastLogAt = 0
    },

    updateContext(nextContext: StreamAnalyzerContext) {
      context = nextContext
    },

    observeRuntime(entry: ChatMarkdownRuntimeMetric) {
      latestSample = createRuntimeSample(entry, context)
      latestSample.finalInStream = finalInStreamCommits
      samples = [...samples, latestSample].slice(-SAMPLE_LIMIT)
      fullSamples = [...fullSamples, latestSample].slice(-FULL_SAMPLE_LIMIT)
      logIfNeeded()
    },

    observeRender(entry: ChatMarkdownRenderMetric) {
      if (entry.scope === 'finalInStream') {
        finalInStreamCommits += 1
      }

      if (!latestSample) return
      if (entry.scope === 'message') {
        latestSample.messageMs = entry.actualDuration
      }
      if (entry.scope === 'open') {
        latestSample.openMs = entry.actualDuration
      }
      latestSample.finalInStream = finalInStreamCommits
      logIfNeeded()
    },

    logFullReport(summary: Record<string, unknown> = {}) {
      const latest = latestSample
      const issues = analyze(samples)
      console.info('[chat-stream-perf:full]', {
        summary,
        latest,
        issues,
        recentWindow: samples,
        samples: fullSamples,
      })
      if (typeof console.table === 'function') {
        console.table(fullSamples)
      }
    },
  }
}

export { createStreamAnalyzer }
