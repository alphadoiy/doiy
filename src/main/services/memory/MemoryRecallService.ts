import type { ChatModelMessage } from '../chat/pipelines/types'
import { getLogger } from '../logging/LoggerService'
import { getMemoryService, type MemorySearchResult } from './MemoryService'

const logger = getLogger('memory.recall')
const DEFAULT_MAX_SUMMARY_CHARS = 360

export type MemoryRecallResult = {
  summary: string
  results: MemorySearchResult[]
}

function clip(value: string, max: number): string {
  return value.length > max ? `${value.slice(0, max)}...` : value
}

function buildQuery(question: string, messages: ChatModelMessage[]): string {
  const recent = messages
    .slice(-4)
    .map((message) => message.content)
    .join('\n')
  return `${question}\n${recent}`.trim()
}

export class MemoryRecallService {
  async recall(input: {
    question: string
    contextMessages: ChatModelMessage[]
    maxSummaryChars?: number
  }): Promise<MemoryRecallResult> {
    const maxSummaryChars = Math.max(120, Math.min(input.maxSummaryChars ?? DEFAULT_MAX_SUMMARY_CHARS, 800))
    const query = buildQuery(input.question, input.contextMessages)
    if (!query) return { summary: '', results: [] }

    const results = getMemoryService().search(query, {
      topK: 4,
      layers: ['profile', 'project', 'daily'],
    })

    if (results.length === 0 || results[0].score < 0.2) {
      logger.debug({ resultCount: results.length, topScore: results[0]?.score ?? 0 }, 'active memory recall skipped')
      return { summary: '', results }
    }

    const lines = results
      .slice(0, 3)
      .map(({ item }) => `- [${item.layer}] ${item.title}: ${clip(item.body.replace(/\s+/g, ' '), 180)}`)
    const summary = clip(lines.join('\n'), maxSummaryChars)
    logger.info({ resultCount: results.length, summaryLength: summary.length }, 'active memory recalled')
    return { summary, results }
  }
}

let singleton: MemoryRecallService | null = null

export function getMemoryRecallService(): MemoryRecallService {
  if (!singleton) singleton = new MemoryRecallService()
  return singleton
}
