import type { AgentStreamEventKind, AgentStreamEventPayloadMap } from '@/shared/ipc'
import type { App } from 'electron'
import type { WikiCompileJobPayload } from '../agent/types'
import { getLogger } from '../logging/LoggerService'
import { appendWikiLog, rebuildWikiIndex } from './WikiStorageService'
import { WikiAgentEngine } from './WikiAgentEngine'
import {
  type CodedWikiError,
  createWikiError,
  type WikiErrorCode,
  type WikiSourceSnapshot,
  WikiSourceService,
} from './WikiSourceService'
import { getWikiStatusRepository } from './WikiStatusRepository'

const compileLogger = getLogger('wiki.compile')
const writebackLogger = getLogger('wiki.writeback')
const cleanupLogger = getLogger('wiki.cleanup')

type AgentEngineEvent = {
  [K in AgentStreamEventKind]: {
    kind: K
    payload: AgentStreamEventPayloadMap[K]
  }
}[AgentStreamEventKind]

export interface WikiCompileInput {
  sourceId: string
  jobId?: string
  traceId?: string
  contentHash?: string
  trigger?: string
  sourceRunId?: string
  modelId?: string
  sourceSnapshot?: WikiCompileJobPayload['sourceSnapshot']
  runId: string
  abortSignal?: AbortSignal
  onEvent?: (event: AgentEngineEvent) => void
}

export interface WikiPersistInsightInput {
  question: string
  answer: string
  jobId?: string
  traceId?: string
  trigger?: string
  sourceRunId?: string
  modelId?: string
  runId: string
  abortSignal?: AbortSignal
  onEvent?: (event: AgentEngineEvent) => void
}

export interface WikiCleanupInput {
  sourceId: string
  sourceName: string
  jobId?: string
  traceId?: string
  trigger?: string
  sourceRunId?: string
  modelId?: string
  runId: string
  abortSignal?: AbortSignal
  onEvent?: (event: AgentEngineEvent) => void
}

export interface WikiTaskResult {
  status: 'succeeded' | 'skipped'
  message: string
  sourceId?: string
  contentHash?: string
  indexUpdated: boolean
  errorCode?: string
}

type BaseLogContext = {
  traceId?: string
  jobId?: string
  runId: string
  trigger: string
  stage: string
  sourceId?: string
  model: string
}

function clip(value: string, max = 1200): string {
  return value.length > max ? `${value.slice(0, max)}…` : value
}

function toSafeWikiError(error: unknown, fallback: WikiErrorCode): CodedWikiError {
  if (error instanceof Error) {
    const code = (error as CodedWikiError).code
    if (typeof code === 'string' && code.startsWith('WIKI_')) {
      return error as CodedWikiError
    }
    return createWikiError(fallback, error.message)
  }
  return createWikiError(fallback, 'Unknown wiki error')
}


export class WikiCompilerService {
  private readonly sourceService = new WikiSourceService()
  private readonly agentEngine: WikiAgentEngine

  constructor(app: App) {
    this.agentEngine = new WikiAgentEngine(app)
  }

  async compileSource(input: WikiCompileInput): Promise<WikiTaskResult> {
    const startedAt = Date.now()
    const trigger = input.trigger ?? 'source-register'
    const trace: BaseLogContext = {
      traceId: input.traceId,
      jobId: input.jobId,
      runId: input.runId,
      sourceId: input.sourceId,
      trigger,
      stage: 'compile-source',
      model: input.modelId ?? 'default',
    }

    compileLogger.info(trace, 'wiki compile task started')
    getWikiStatusRepository().setStatus(input.sourceId, { status: 'compiling' })

    try {
      const source: WikiSourceSnapshot = input.sourceSnapshot
        ? {
            sourceId: input.sourceSnapshot.sourceId,
            sourceName: input.sourceSnapshot.sourceName,
            fileType: input.sourceSnapshot.fileType as WikiSourceSnapshot['fileType'],
            text: input.sourceSnapshot.text,
            contentHash: input.sourceSnapshot.contentHash,
            skipped: input.sourceSnapshot.skipped,
            skipReason: input.sourceSnapshot.skipReason,
          }
        : await this.sourceService.loadSource(input.sourceId)

      if (source.skipped) {
        compileLogger.warn({
          ...trace,
          contentHash: source.contentHash,
          status: 'skipped',
          errorCode: 'WIKI_SOURCE_SKIPPED',
          reason: source.skipReason,
          durationMs: Date.now() - startedAt,
        }, 'wiki compile skipped: source is not parsable')
        appendWikiLog({
          kind: 'compile',
          title: source.sourceName,
          runId: input.runId,
          sourceId: source.sourceId,
          trigger,
          status: 'skipped',
          errorCode: 'WIKI_SOURCE_SKIPPED',
        })
        getWikiStatusRepository().setStatus(source.sourceId, {
          status: 'failed',
          errorCode: 'WIKI_SOURCE_SKIPPED',
          errorMessage: source.skipReason ?? 'Source skipped',
        })
        return {
          status: 'skipped',
          message: source.skipReason ?? 'Source skipped',
          sourceId: source.sourceId,
          contentHash: source.contentHash,
          indexUpdated: false,
          errorCode: 'WIKI_SOURCE_SKIPPED',
        }
      }

      const systemPrompt = [
        '你是 Doiy Wiki 编译器。',
        '目标：把原始资料编译进现有 Wiki，而不是重写全部页面。',
        '流程：',
        '1. 用 wiki_list 查看现有页面。',
        '2. 用 wiki_read 阅读相关页面，识别需要更新的页面。',
        '3. 用 wiki_write 更新相关页面，并保证页面之间有交叉引用。',
        '4. 若出现矛盾，请在页面中显式标注冲突来源与待确认点。',
        '5. 每个被更新页面必须保留“来源/依据”或“待验证”小节，记录来源 ID、来源标题、来源哈希或问答 runId。',
        '输出要求：简洁中文。你可以写多个页面。',
      ].join('\n')

      const sourceContext = [
        `来源 ID: ${source.sourceId}`,
        `来源标题: ${source.sourceName}`,
        `来源类型: ${source.fileType}`,
        `来源哈希: ${source.contentHash}`,
        '',
        '请根据以下原始资料内容执行编译：',
        clip(source.text, 16000),
      ].join('\n')

      await this.agentEngine.execute(`编译来源 ${source.sourceName}`, input.runId, {
        abortSignal: input.abortSignal,
        onEvent: input.onEvent,
        modelId: input.modelId,
        allowWrite: true,
        systemPrompt,
        modelMessages: [{ role: 'user', content: sourceContext }],
      })

      const index = rebuildWikiIndex()
      appendWikiLog({
        kind: 'compile',
        title: source.sourceName,
        runId: input.runId,
        sourceId: source.sourceId,
        trigger,
        status: 'succeeded',
        pageSlugs: [index.slug],
      })

      compileLogger.info({
        ...trace,
        sourceId: source.sourceId,
        contentHash: source.contentHash,
        pageSlugs: [index.slug],
        durationMs: Date.now() - startedAt,
        status: 'succeeded',
      }, 'wiki compile task completed')

      getWikiStatusRepository().setStatus(source.sourceId, { status: 'succeeded' })

      return {
        status: 'succeeded',
        message: 'Wiki compile completed',
        sourceId: source.sourceId,
        contentHash: source.contentHash,
        indexUpdated: true,
      }
    } catch (error) {
      const safeError = toSafeWikiError(error, 'WIKI_COMPILE_FAILED')
      compileLogger.warn({
        ...trace,
        sourceId: input.sourceId,
        status: 'skipped',
        errorCode: safeError.code,
        errorMessage: safeError.message,
        pageSlugs: [],
        durationMs: Date.now() - startedAt,
      }, 'wiki compile task skipped due to non-fatal error')
      appendWikiLog({
        kind: 'compile',
        title: input.sourceId,
        runId: input.runId,
        sourceId: input.sourceId,
        trigger,
        status: 'skipped',
        errorCode: safeError.code,
      })
      getWikiStatusRepository().setStatus(input.sourceId, {
        status: 'failed',
        errorCode: safeError.code,
        errorMessage: safeError.message,
      })
      return {
        status: 'skipped',
        message: safeError.message,
        sourceId: input.sourceId,
        contentHash: input.contentHash,
        indexUpdated: false,
        errorCode: safeError.code,
      }
    }
  }

  async persistInsight(input: WikiPersistInsightInput): Promise<WikiTaskResult> {
    const startedAt = Date.now()
    const trigger = input.trigger ?? 'post-query'
    const trace: BaseLogContext = {
      traceId: input.traceId,
      jobId: input.jobId,
      runId: input.runId,
      trigger,
      stage: 'persist-insight',
      model: input.modelId ?? 'default',
    }
    writebackLogger.info(trace, 'wiki writeback task started')

    try {
      const systemPrompt = [
        '你是 Doiy Wiki 写回器。',
        '目标：将用户问答中的新洞察沉淀到 Wiki。',
        '流程：',
        '1. 用 wiki_list / wiki_read 找到相关页面。',
        '2. 用 wiki_write 更新页面；如需新增页面，请同步在 index 中可被发现。',
        '3. 若结论不确定，明确写出“待验证”。',
        '4. 写回内容必须保留“来源/依据”小节，记录本次问题、sourceRunId/runId，避免无来源二手结论。',
        '输出要求：简洁中文。',
      ].join('\n')

      const context = [
        `问题：${input.question}`,
        '',
        '答案摘要：',
        clip(input.answer, 12000),
      ].join('\n')

      await this.agentEngine.execute(input.question, input.runId, {
        abortSignal: input.abortSignal,
        onEvent: input.onEvent,
        modelId: input.modelId,
        allowWrite: true,
        systemPrompt,
        modelMessages: [{ role: 'user', content: context }],
      })

      const index = rebuildWikiIndex()
      appendWikiLog({
        kind: 'writeback',
        title: clip(input.question, 80),
        runId: input.runId,
        trigger,
        status: 'succeeded',
        pageSlugs: [index.slug],
      })

      writebackLogger.info({
        ...trace,
        pageSlugs: [index.slug],
        durationMs: Date.now() - startedAt,
        status: 'succeeded',
      }, 'wiki writeback task completed')

      return {
        status: 'succeeded',
        message: 'Wiki writeback completed',
        indexUpdated: true,
      }
    } catch (error) {
      const safeError = toSafeWikiError(error, 'WIKI_WRITEBACK_FAILED')
      writebackLogger.warn({
        ...trace,
        status: 'skipped',
        errorCode: safeError.code,
        errorMessage: safeError.message,
        pageSlugs: [],
        durationMs: Date.now() - startedAt,
      }, 'wiki writeback task skipped due to non-fatal error')
      appendWikiLog({
        kind: 'writeback',
        title: clip(input.question, 80),
        runId: input.runId,
        trigger,
        status: 'skipped',
        errorCode: safeError.code,
      })
      return {
        status: 'skipped',
        message: safeError.message,
        indexUpdated: false,
        errorCode: safeError.code,
      }
    }
  }

  async cleanupDeletedSource(input: WikiCleanupInput): Promise<WikiTaskResult> {
    const startedAt = Date.now()
    const trigger = input.trigger ?? 'delete'
    const trace: BaseLogContext = {
      traceId: input.traceId,
      jobId: input.jobId,
      runId: input.runId,
      sourceId: input.sourceId,
      trigger,
      stage: 'cleanup-deleted-source',
      model: input.modelId ?? 'default',
    }
    cleanupLogger.info(trace, 'wiki cleanup task started')

    try {
      const systemPrompt = [
        '你是 Doiy Wiki 清理器。',
        '目标：用户已删除一个来源文档，请清理 wiki 中依赖该来源的内容。',
        '流程：',
        '1. 用 wiki_list 查看现有页面。',
        '2. 用 wiki_read 阅读可能受影响的页面。',
        '3. 删除或改写仅来自该来源的陈述；保留来自其他来源的内容。',
        '4. 若页面几乎完全依赖该来源且无保留价值，使用 wiki_delete 删除页面。',
        '5. 如仍需保留信息但置信度不足，明确标注“待验证”。',
        '输出要求：简洁中文。',
      ].join('\n')

      const cleanupContext = [
        '以下来源文档已被用户删除，请清理 wiki：',
        `来源 ID: ${input.sourceId}`,
        `来源标题: ${input.sourceName}`,
        '',
        '请审查并更新受影响页面，必要时删除页面。',
      ].join('\n')

      await this.agentEngine.execute(`清理已删除来源 ${input.sourceName}`, input.runId, {
        abortSignal: input.abortSignal,
        onEvent: input.onEvent,
        modelId: input.modelId,
        allowWrite: true,
        systemPrompt,
        modelMessages: [{ role: 'user', content: cleanupContext }],
      })

      const index = rebuildWikiIndex()
      appendWikiLog({
        kind: 'compile',
        title: `cleanup:${input.sourceName}`,
        runId: input.runId,
        sourceId: input.sourceId,
        trigger,
        status: 'succeeded',
        pageSlugs: [index.slug],
      })

      cleanupLogger.info({
        ...trace,
        pageSlugs: [index.slug],
        durationMs: Date.now() - startedAt,
        status: 'succeeded',
      }, 'wiki cleanup task completed')

      return {
        status: 'succeeded',
        message: 'Wiki cleanup completed',
        sourceId: input.sourceId,
        indexUpdated: true,
      }
    } catch (error) {
      const safeError = toSafeWikiError(error, 'WIKI_COMPILE_FAILED')
      cleanupLogger.warn({
        ...trace,
        status: 'skipped',
        errorCode: safeError.code,
        errorMessage: safeError.message,
        pageSlugs: [],
        durationMs: Date.now() - startedAt,
      }, 'wiki cleanup task skipped due to non-fatal error')
      appendWikiLog({
        kind: 'compile',
        title: `cleanup:${input.sourceName}`,
        runId: input.runId,
        sourceId: input.sourceId,
        trigger,
        status: 'skipped',
        errorCode: safeError.code,
      })
      return {
        status: 'skipped',
        message: safeError.message,
        sourceId: input.sourceId,
        indexUpdated: false,
        errorCode: safeError.code,
      }
    }
  }
}
