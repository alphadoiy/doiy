import path from 'node:path'
import type { App } from 'electron'
import type { AgentStreamEventKind, AgentStreamEventPayloadMap, PiAgentStreamEvent, PiToolApprovalRequest } from '@/shared/ipc'
import { truncateText } from '@/shared/textPreview'
import { getDatabase } from '../database'
import { getLogger } from '../logging/LoggerService'
import { loadAgentWorkspaceSettings } from '../preferences/PreferenceService'
import type { HybridSearchService } from '../retrieval/HybridSearchService'
import { expandSkillCommand } from '../skills'
import { DoiyAgentHarnessRunner } from './DoiyAgentHarnessRunner'
import { buildDoiySystemPrompt } from './DoiyPromptBuilder'
import { resolveModelConfig } from './PiModelResolver'
import { buildAgentTools, createDefaultToolRegistry, type DoiyToolManifest } from './tools'
import type { AgentCitation, AgentQueryRequest, AgentQueryResult, DoiyActivatedSkillContext } from './types'

const MAX_CITATIONS = 5
const MAX_AGENT_LOG_CHARS = 4000

type AgentQueryStreamEvent = {
  [K in AgentStreamEventKind]: {
    kind: K
    payload: AgentStreamEventPayloadMap[K]
  }
}[AgentStreamEventKind]

type ExecuteOptions = {
  abortSignal?: AbortSignal
  onEvent?: (event: AgentQueryStreamEvent) => void
  onPiEvent?: (event: PiAgentStreamEvent) => void
  onApprovalRequired?: (
    request: PiToolApprovalRequest,
  ) => Promise<{ approved: boolean; reason?: string }>
  allowedWriteTools?: string[]
  enableWriteTools?: boolean
  skipKnowledgeRetrieval?: boolean
  systemPrompt?: string
  systemPromptAppend?: string
  thinkingEnabled?: boolean
  modelId?: string
  modelMessages?: Array<{
    role: 'system' | 'user' | 'assistant'
    content: string
  }>
  initialActivatedSkills?: DoiyActivatedSkillContext[]
}

type ModelMessageInput = { role: 'system' | 'user' | 'assistant'; content: string }

function buildNoEvidenceAnswer(question: string): string {
  return `当前索引范围未找到足够依据来回答「${question}」。请缩小范围、补充文档，或等待索引完成后再试。`
}

function buildKnowledgeGroundedPrompt(question: string, knowledgeContext: string): string {
  const trimmedContext = knowledgeContext.trim()
  if (!trimmedContext) return question
  return [
    `问题：${question.trim() || question}`,
    '',
    '请优先基于以下知识库引用回答。若引用不足以支持结论，请明确说明依据不足，不要编造未在引用中出现的事实。',
    '',
    '可用引用：',
    trimmedContext,
  ].join('\n')
}

function clipForLog(value: string): string {
  return truncateText(value, MAX_AGENT_LOG_CHARS)
}

function injectKnowledgeContextIntoLastUserMessage(
  messages: ModelMessageInput[],
  fallbackQuestion: string,
  knowledgeContext: string,
): ModelMessageInput[] {
  if (!knowledgeContext.trim()) return messages

  const next = [...messages]
  for (let index = next.length - 1; index >= 0; index -= 1) {
    const message = next[index]
    if (message?.role !== 'user') continue
    next[index] = {
      ...message,
      content: buildKnowledgeGroundedPrompt(message.content, knowledgeContext),
    }
    return next
  }

  return [
    ...next,
    {
      role: 'user',
      content: buildKnowledgeGroundedPrompt(fallbackQuestion, knowledgeContext),
    },
  ]
}

function normalizeModelMessages(messages: ModelMessageInput[]): ModelMessageInput[] {
  const normalized: ModelMessageInput[] = []
  for (const message of messages) {
    const content = message.content.trim()
    if (!content) continue
    const last = normalized[normalized.length - 1]
    if (last && last.role === message.role && last.content === content) continue
    normalized.push({ role: message.role, content })
  }
  return normalized
}

function flattenWorkspaceRoots(baseCwd: string, additionalWorkingDirectories: string[]): string[] {
  return [baseCwd, ...additionalWorkingDirectories]
    .map((item) => path.resolve(item))
    .filter((item, index, arr) => arr.indexOf(item) === index)
}

export class AgentQueryEngine {
  private readonly logger = getLogger('agent.query')

  constructor(
    private readonly app: App,
    private readonly hybridSearchService: HybridSearchService,
  ) {}

  async execute(request: AgentQueryRequest, runId: string, options?: ExecuteOptions): Promise<AgentQueryResult> {
    const question = request.question.trim()
    if (!question) {
      throw new Error('Question is required.')
    }

    try {
      const skipKnowledgeRetrieval = options?.skipKnowledgeRetrieval === true
      const resolvedMode: 'global' | 'focused' = request.mode === 'focused' ? 'focused' : 'global'
      const retrievalResult = skipKnowledgeRetrieval
        ? {
            chunks: [],
            citations: [],
            searchMeta: {
              model: '',
              topK: 0,
              scope: resolvedMode,
              recall: { vector: 0, fts: 0 },
              fusion: { strategy: 'rrf' as const, rrfK: 60, candidateCount: 0 },
              rerankModel: '',
              rerankLatencyMs: 0,
            },
          }
        : await this.hybridSearchService.search({
            question,
            mode: resolvedMode,
            contextDocumentIds: request.contextDocumentIds,
            topK: MAX_CITATIONS,
          })

      const citations = retrievalResult.citations.map((citation) => ({
        chunkId: citation.chunkId,
        documentId: citation.documentId,
        documentName: citation.documentName,
        startOffset: citation.startOffset,
        endOffset: citation.endOffset,
        offsetScope: citation.offsetScope,
        page: citation.page,
        paragraph: citation.paragraph,
        quote: citation.quote,
      })) satisfies AgentCitation[]

      options?.onEvent?.({
        kind: 'agent.query.meta',
        payload: { citations },
      })

      if (!skipKnowledgeRetrieval && citations.length === 0) {
        const answer = buildNoEvidenceAnswer(question)
        return { answer, citations: [], runId }
      }

      const knowledgeContext = retrievalResult.chunks
        .slice(0, 5)
        .map((chunk, index) => `[${index + 1}] ${chunk.documentName}${chunk.page ? ` 第${chunk.page}页` : chunk.paragraph ? ` 第${chunk.paragraph}段` : ''}\n${chunk.content}`)
        .join('\n\n')

      const workspace = loadAgentWorkspaceSettings(this.app)
      const roots = flattenWorkspaceRoots(process.cwd(), workspace.additionalWorkingDirectories)
      const searchService = this.hybridSearchService
      const agentTools = buildAgentTools(roots, {
        allowedWriteTools: options?.allowedWriteTools,
        enableWriteTools: options?.enableWriteTools,
        getSearchService: () => searchService,
      })
      const toolNames = agentTools.map((t) => t.name)
      const registry = createDefaultToolRegistry()
      const activeManifests = toolNames
        .map((name) => registry.get(name))
        .filter((manifest): manifest is DoiyToolManifest => Boolean(manifest))
      const systemPrompt = buildDoiySystemPrompt({
        manifests: activeManifests,
        profile: 'query',
        systemPromptAppend: options?.systemPromptAppend,
        systemPromptOverride: options?.systemPrompt,
      })

      const baseModelMessages: ModelMessageInput[] = options?.modelMessages?.length
        ? options.modelMessages
        : [{ role: 'user', content: question }]
      const modelMessages = skipKnowledgeRetrieval
        ? baseModelMessages
        : injectKnowledgeContextIntoLastUserMessage(baseModelMessages, question, knowledgeContext)
      const messages = normalizeModelMessages(modelMessages)

      this.logger.info({
        runId,
        mode: request.mode ?? 'global',
        contextDocumentIds: request.contextDocumentIds ?? [],
        citationCount: citations.length,
        knowledgeContextLength: knowledgeContext.length,
        retrievalModel: retrievalResult.searchMeta.model,
      }, 'query start')

      const { model, apiKey } = resolveModelConfig(this.app, options?.modelId)
      this.logger.info({
        runId,
        model: model.id,
        requestedModel: options?.modelId,
        toolNames: agentTools.map((t) => t.name),
        roots,
        system: clipForLog(systemPrompt),
        messages: messages.map((message) => ({ role: message.role, content: clipForLog(message.content) })),
      }, 'model request')

      const promptIndex = (() => {
        for (let index = messages.length - 1; index >= 0; index -= 1) {
          if (messages[index]?.role === 'user') return index
        }
        return -1
      })()
      const rawPromptContent = promptIndex >= 0 ? messages[promptIndex].content : question
      let promptContent = rawPromptContent
      try {
        promptContent = expandSkillCommand(rawPromptContent)
      } catch (error) {
        this.logger.warn({
          error: error instanceof Error ? error.message : String(error),
          runId,
        }, 'skill command expansion failed')
      }
      const seedMessages = promptIndex >= 0 ? messages.filter((_, index) => index !== promptIndex) : messages
      const runner = new DoiyAgentHarnessRunner()
      const runResult = await runner.run({
        abortSignal: options?.abortSignal,
        apiKey,
        cwd: process.cwd(),
        model,
        onApprovalRequired: options?.onApprovalRequired,
        onPiEvent: options?.onPiEvent,
        prompt: promptContent,
        runId,
        seedMessages: seedMessages.flatMap((message) => {
          if (message.role === 'system') return []
          return [{ content: message.content, role: message.role }]
        }),
        systemPrompt,
        thinkingLevel: options?.thinkingEnabled ? 'medium' : 'off',
        tools: agentTools,
      })

      if (runResult.terminalErrorMessage) {
        throw new Error(`DOIY_AGENT_RUNTIME_ERROR: ${runResult.terminalErrorMessage}`)
      }

      const trimmedText = runResult.finalText || runResult.fullText.trim()
      if (!trimmedText && !runResult.hasToolEvent) {
        const answer = '模型本轮没有返回内容，也没有发起工具调用。请重试一次，或换一个更明确的请求。'
        this.persistCitations(runId, citations)
        this.logger.warn({ runId, citationCount: citations.length }, 'model returned empty response without tool events')
        return { answer, citations, runId }
      }

      if (!trimmedText) {
        this.persistCitations(runId, citations)
        this.logger.warn({ runId, citationCount: citations.length }, 'model returned empty final answer after tool events')
        return { answer: '', citations, runId }
      }

      const answer = trimmedText
      this.persistCitations(runId, citations)
      this.logger.info({ runId, answerLength: answer.length, citationCount: citations.length }, 'query complete')
      return { answer, citations, runId }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      this.logger.error({ runId, message }, 'query failed')
      throw error
    }
  }

  private persistCitations(runId: string, citations: AgentCitation[]): void {
    if (citations.length === 0) return
    const db = getDatabase()
    const now = Date.now()
    const insert = db.prepare(`
      INSERT INTO citations (
        id, answer_run_id, chunk_id, document_id, start_offset, end_offset, offset_scope, page, paragraph, quote, created_at
      ) VALUES (lower(hex(randomblob(16))), ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    const tx = db.transaction((items: AgentCitation[]) => {
      for (const citation of items) {
        insert.run(
          runId,
          citation.chunkId ?? null,
          citation.documentId,
          citation.startOffset ?? null,
          citation.endOffset ?? null,
          citation.offsetScope ?? null,
          citation.page ?? null,
          citation.paragraph ?? null,
          citation.quote ?? null,
          now,
        )
      }
    })
    tx(citations)
  }
}
