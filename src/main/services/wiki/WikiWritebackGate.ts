import { getLogger } from '../logging/LoggerService'

const logger = getLogger('wiki.writeback.gate')

export type WikiWritebackDecision = {
  shouldPersist: boolean
  reason: string
}

const SIGNAL_PATTERNS = [
  /结论/,
  /决定/,
  /原则/,
  /约定/,
  /架构/,
  /方案/,
  /取舍/,
  /风险/,
  /待验证/,
  /引用/,
  /来源/,
  /\bmust\b/i,
  /\bshould\b/i,
  /\bdecision\b/i,
  /\btrade-?off\b/i,
]

const LOW_VALUE_PATTERNS = [
  /^(好的|可以|明白|收到)[。.!！]*$/,
  /无法回答/,
  /未找到足够依据/,
  /没有足够信息/,
]

export class WikiWritebackGate {
  shouldPersist(input: { question: string; answer: string }): WikiWritebackDecision {
    const question = input.question.trim()
    const answer = input.answer.trim()

    if (answer.length < 160) {
      return { shouldPersist: false, reason: 'answer-too-short' }
    }
    if (LOW_VALUE_PATTERNS.some((pattern) => pattern.test(answer))) {
      return { shouldPersist: false, reason: 'low-value-answer' }
    }

    const combined = `${question}\n${answer}`
    const signalCount = SIGNAL_PATTERNS.filter((pattern) => pattern.test(combined)).length
    if (signalCount === 0 && answer.length < 600) {
      return { shouldPersist: false, reason: 'no-long-term-signal' }
    }

    const reason = signalCount > 0 ? `long-term-signal:${signalCount}` : 'substantial-answer'
    logger.info({ reason, questionLength: question.length, answerLength: answer.length }, 'wiki writeback accepted')
    return { shouldPersist: true, reason }
  }
}

let singleton: WikiWritebackGate | null = null

export function getWikiWritebackGate(): WikiWritebackGate {
  if (!singleton) singleton = new WikiWritebackGate()
  return singleton
}
