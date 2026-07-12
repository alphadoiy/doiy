import type { App } from 'electron'
import type { AgentStreamEventKind, AgentStreamEventPayloadMap } from '@/shared/ipc'
import type { AgentQueryResult } from '../agent/types'
import type { AgentOrchestrator } from '../agent/AgentOrchestrator'
import { getLogger } from '../logging/LoggerService'
import { appendWikiLog, listWikiPages, readWikiPage } from './WikiStorageService'
import { WikiAgentEngine } from './WikiAgentEngine'
import { getWikiWritebackGate } from './WikiWritebackGate'

const logger = getLogger('wiki.query')
const MAX_INDEX_CHARS = 3000

type AgentEngineEvent = {
  [K in AgentStreamEventKind]: {
    kind: K
    payload: AgentStreamEventPayloadMap[K]
  }
}[AgentStreamEventKind]

export interface WikiQueryInput {
  question: string
  runId: string
  modelId: string
  modelMessages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>
  systemPromptAppend?: string
  thinkingEnabled?: boolean
  writebackEnabled: boolean
  abortSignal?: AbortSignal
  onEvent: (event: AgentEngineEvent) => void
}

export class WikiQueryService {
  private readonly agentEngine: WikiAgentEngine

  constructor(
    app: App,
    private readonly orchestrator: AgentOrchestrator,
  ) {
    this.agentEngine = new WikiAgentEngine(app)
  }

  async answer(input: WikiQueryInput): Promise<AgentQueryResult> {
    logger.info({
      traceId: input.runId,
      stage: 'query',
      runId: input.runId,
      trigger: 'chat',
      model: input.modelId,
      questionLength: input.question.length,
      writebackEnabled: input.writebackEnabled,
    }, 'wiki query started')

    const wikiIndexContext = this.loadWikiIndexContext()
    const systemPromptParts = [
      '你是 Doiy Wiki 助手。',
      '你只能基于现有 Wiki 页面回答，不要把回答建立在知识库检索上。',
      '回答应结构化、简洁、中文输出。',
      '可以使用 wiki_list、wiki_read 查看已有页面。',
      'Wiki 是整理层，不是原始证据层；涉及不确定内容时明确标注“待验证”。',
    ]

    if (wikiIndexContext) {
      systemPromptParts.push(
        '',
        '## 当前 Wiki 索引',
        wikiIndexContext,
      )
    }
    if (input.systemPromptAppend?.trim()) {
      systemPromptParts.push('', input.systemPromptAppend.trim())
    }

    const result = await this.agentEngine.execute(input.question, input.runId, {
      abortSignal: input.abortSignal,
      onEvent: input.onEvent,
      modelId: input.modelId,
      allowWrite: false,
      systemPrompt: systemPromptParts.join('\n'),
      modelMessages: input.modelMessages,
      thinkingEnabled: input.thinkingEnabled,
    })

    logger.info({
      traceId: input.runId,
      stage: 'query',
      runId: input.runId,
      trigger: 'chat',
      model: input.modelId,
      answerLength: result.answer.length,
      writebackEnabled: input.writebackEnabled,
      status: 'succeeded',
    }, 'wiki query completed')
    appendWikiLog({
      kind: 'query',
      title: input.question.slice(0, 80),
      runId: input.runId,
      trigger: 'chat',
      status: 'succeeded',
    })

    const writebackDecision = input.writebackEnabled
      ? getWikiWritebackGate().shouldPersist({ question: input.question, answer: result.answer })
      : { shouldPersist: false, reason: 'disabled' }

    if (writebackDecision.shouldPersist) {
      try {
        const job = this.orchestrator.startJob({
          taskType: 'wiki_persist_insight',
          payload: {
            question: input.question,
            answer: result.answer,
            trigger: 'post-query',
            sourceRunId: input.runId,
          },
        })
        logger.info({
          traceId: input.runId,
          stage: 'writeback-enqueue',
          runId: input.runId,
          trigger: 'post-query',
          jobId: job.id,
          reason: writebackDecision.reason,
          status: 'queued',
        }, 'wiki writeback job scheduled')
      } catch (error) {
        logger.warn({
          traceId: input.runId,
          stage: 'writeback-enqueue',
          runId: input.runId,
          trigger: 'post-query',
          status: 'skipped',
          errorCode: 'WIKI_WRITEBACK_ENQUEUE_FAILED',
          error: error instanceof Error ? error.message : String(error),
        }, 'wiki writeback scheduling failed (silent)')
      }
    } else if (input.writebackEnabled) {
      logger.info({
        traceId: input.runId,
        stage: 'writeback-gate',
        runId: input.runId,
        trigger: 'post-query',
        reason: writebackDecision.reason,
        status: 'skipped',
      }, 'wiki writeback skipped by gate')
    }

    return result
  }

  private loadWikiIndexContext(): string | null {
    try {
      const indexPage = readWikiPage('index')
      if (indexPage?.content.trim()) {
        return indexPage.content.length > MAX_INDEX_CHARS
          ? `${indexPage.content.slice(0, MAX_INDEX_CHARS)}…`
          : indexPage.content
      }

      const pages = listWikiPages().filter((page) => page.slug !== 'index')
      if (pages.length === 0) return null

      return pages
        .map((page) => `- [[${page.slug}]] — ${page.title}`)
        .join('\n')
    } catch (error) {
      logger.warn({ error: error instanceof Error ? error.message : String(error) }, 'failed to load wiki index context')
      return null
    }
  }
}
