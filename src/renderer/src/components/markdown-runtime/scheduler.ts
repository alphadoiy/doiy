import type { MarkdownScheduler, MarkdownSchedulerMetrics } from './types'

const MIN_BATCH_CHARS = 24
const MID_BATCH_CHARS = 96
const HIGH_BATCH_CHARS = 256
const MAX_BATCH_CHARS = 512
const DEFAULT_FLUSH_INTERVAL_MS = 20
const CATCH_UP_FLUSH_INTERVAL_MS = 12
const DEGRADED_FLUSH_INTERVAL_MS = 32

export function createAdaptiveMarkdownScheduler(): MarkdownScheduler {
  let pressure = 0
  let metrics: MarkdownSchedulerMetrics = {
    backlogChars: 0,
    lastBatchChars: 0,
    flushIntervalMs: DEFAULT_FLUSH_INTERVAL_MS,
    longTaskCount: 0,
  }

  return {
    getMetrics() {
      return metrics
    },

    pickBatchSize(backlogChars) {
      pressure = Math.max(pressure - 1, 0)
      const degraded = pressure > 0
      const batchSize = backlogChars > 2400
        ? MAX_BATCH_CHARS
        : backlogChars > 1200
          ? HIGH_BATCH_CHARS
          : backlogChars > 500
          ? MID_BATCH_CHARS
          : MIN_BATCH_CHARS
      const shouldCatchUp = backlogChars > 1000
      const nextBatch = degraded && !shouldCatchUp
        ? Math.max(MIN_BATCH_CHARS, Math.floor(batchSize / 2))
        : batchSize

      metrics = {
        ...metrics,
        backlogChars,
        lastBatchChars: nextBatch,
        flushIntervalMs: shouldCatchUp
          ? CATCH_UP_FLUSH_INTERVAL_MS
          : degraded
            ? DEGRADED_FLUSH_INTERVAL_MS
            : DEFAULT_FLUSH_INTERVAL_MS,
      }

      return metrics.lastBatchChars
    },

    observeLongTask(durationMs) {
      if (durationMs <= 50) return
      pressure = Math.min(pressure + Math.ceil(durationMs / 50), 8)
      metrics = {
        ...metrics,
        longTaskCount: metrics.longTaskCount + 1,
        flushIntervalMs: DEGRADED_FLUSH_INTERVAL_MS,
      }
    },
  }
}
