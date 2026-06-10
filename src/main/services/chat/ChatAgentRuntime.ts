import type { App } from 'electron'
import path from 'node:path'
import { AgentHarness, InMemorySessionRepo } from '@earendil-works/pi-agent-core'
import type { AgentMessage } from '@earendil-works/pi-agent-core'
import { NodeExecutionEnv } from '@earendil-works/pi-agent-core/node'
import type { AgentCitation, ChatPipelineMode } from '@/shared/ipc'
import { buildDoiyOperationalPromptRules } from '../agent/DoiyPromptRules'
import { resolveModelConfig } from '../agent/PiModelResolver'
import { buildAgentTools, buildWikiTools } from '../agent/tools'
import { loadAgentWorkspaceSettings } from '../preferences/PreferenceService'
import { getHybridSearchService } from '../retrieval'
import { buildAvailableSkillsPrompt } from '../skills'
import { listWikiPages, readWikiPage } from '../wiki'
import { ChatAgentSessionStore } from './ChatAgentSessionStore'
import type { ChatDebugLogService } from './ChatDebugLogService'
import type { ActiveChatStream, ChatHarnessSession } from './ChatStreamTypes'

const MAX_WIKI_INDEX_CHARS = 3000

const ARTIFACT_REQUEST_RE = /\b(pdf|html|htm|png|jpe?g|webp|xlsx|xls|csv|pptx?)\b|产物|导出|生成文件|生成.*文件|生成.*报告|生成.*攻略/i

function flattenWorkspaceRoots(baseCwd: string, additionalWorkingDirectories: string[]): string[] {
  return [baseCwd, ...additionalWorkingDirectories]
    .map((item) => path.resolve(item))
    .filter((item, index, arr) => arr.indexOf(item) === index)
}

function loadWikiIndexContext(): string | null {
  try {
    const indexPage = readWikiPage('index')
    if (indexPage?.content.trim()) {
      return indexPage.content.length > MAX_WIKI_INDEX_CHARS
        ? `${indexPage.content.slice(0, MAX_WIKI_INDEX_CHARS)}…`
        : indexPage.content
    }

    const pages = listWikiPages().filter((page) => page.slug !== 'index')
    if (pages.length === 0) return null

    return pages.map((page) => `- [[${page.slug}]] — ${page.title}`).join('\n')
  } catch {
    return null
  }
}

export class ChatAgentRuntime {
  private readonly agentSessionStore = new ChatAgentSessionStore()
  private readonly busySessionCounts = new Map<string, number>()
  private readonly runtimeSessions = new Map<string, ChatHarnessSession>()

  constructor(
    private readonly app: App,
    private readonly debugLogService: ChatDebugLogService,
  ) {}

  allowedWriteToolsForRequest(message: string): string[] {
    const isArtifactRequest = ARTIFACT_REQUEST_RE.test(message)
    return [
      ...(isArtifactRequest ? [] : ['note_write']),
      'file_write',
      'file_edit',
      'skill_create',
      'skill_update',
      'skill_toggle',
      'skill_import_zip',
      'skill_install_from_url',
      'skill_action_run',
      'shell',
      'resource_download',
    ]
  }

  commitAgentTurn(active: ActiveChatStream, messages: AgentMessage[]): void {
    const committedCount = this.agentSessionStore.commitTurn({
      messages,
      runId: active.runId,
      sessionId: active.sessionId,
      turnId: active.turnId,
    })
    if (committedCount === 0) return

    const runtimeSession = this.runtimeSessions.get(active.sessionId)
    if (runtimeSession) {
      runtimeSession.historyMessageCount += committedCount
    }
    this.debugLogService.append(active.debugLogPath, {
      type: 'agent.session.turn.committed',
      timestamp: Date.now(),
      streamId: active.streamId,
      sessionId: active.sessionId,
      messageId: active.messageId,
      data: {
        runId: active.runId,
        turnId: active.turnId,
        messageCount: committedCount,
        historyMessageCount: runtimeSession?.historyMessageCount,
      },
    })
  }

  releaseSession(sessionId: string): void {
    const count = this.busySessionCounts.get(sessionId) ?? 0
    if (count <= 1) {
      this.busySessionCounts.delete(sessionId)
      return
    }
    this.busySessionCounts.set(sessionId, count - 1)
  }

  discardRuntimeSession(active: ActiveChatStream, reason: string): void {
    const discarded = this.runtimeSessions.delete(active.sessionId)
    this.debugLogService.append(active.debugLogPath, {
      type: 'agent.session.runtime.discarded',
      timestamp: Date.now(),
      streamId: active.streamId,
      sessionId: active.sessionId,
      messageId: active.messageId,
      data: {
        discarded,
        reason,
        runId: active.runId,
        turnId: active.turnId,
      },
    })
  }

  async buildPromptInput(input: {
    mode: ChatPipelineMode
    question: string
    contextDocumentIds?: string[]
  }): Promise<{ prompt: string; citations: AgentCitation[] }> {
    if (input.mode === 'default' || input.mode === 'wiki') {
      return { prompt: input.question, citations: [] }
    }

    const retrievalResult = await getHybridSearchService().search({
      question: input.question,
      mode: 'global',
      contextDocumentIds: input.contextDocumentIds,
      topK: 5,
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
    const knowledgeContext = retrievalResult.chunks
      .slice(0, 5)
      .map((chunk, index) => `[${index + 1}] ${chunk.documentName}${chunk.page ? ` 第${chunk.page}页` : chunk.paragraph ? ` 第${chunk.paragraph}段` : ''}\n${chunk.content}`)
      .join('\n\n')
    return {
      citations,
      prompt: `问题：${input.question}\n\n可用引用：\n${knowledgeContext}`,
    }
  }

  async resolveSession(input: {
    allowedWriteTools: string[]
    mode: ChatPipelineMode
    modelId: string
    sessionId: string
    systemPromptAppend?: string
    thinkingEnabled?: boolean
  }): Promise<ChatHarnessSession> {
    const { model, apiKey } = resolveModelConfig(this.app, input.modelId)
    const workspace = loadAgentWorkspaceSettings(this.app)
    const roots = flattenWorkspaceRoots(process.cwd(), workspace.additionalWorkingDirectories)
    const searchService = getHybridSearchService()
    const tools = input.mode === 'wiki'
      ? buildWikiTools({ allowWrite: false })
      : buildAgentTools(roots, {
          allowedWriteTools: input.allowedWriteTools,
          getSearchService: () => searchService,
        })
    const toolNames = tools.map((tool) => tool.name)
    const baseSystemPrompt = input.mode === 'wiki'
      ? this.buildWikiSystemPrompt()
      : [
          '你是 Doiy Agent。若知识库引用存在，必须优先基于引用内容回答。',
          input.mode === 'knowledge'
            ? '当前处于知识库模式：必须优先使用本轮提供的引用上下文，也可以用 knowledge_search 追加检索。'
            : '回答中不要编造未命中的事实；依据不足时明确说明未找到足够依据。',
          `你有以下工具可用：${toolNames.join('、')}。根据任务需要合理使用工具。`,
          '你可以使用写入工具来创建笔记、文档或执行命令，但请谨慎操作，执行前确认用户意图。',
          ...buildDoiyOperationalPromptRules({
            artifactRule: 'chat',
            deliveryVerification: 'full',
            shellTimeout: true,
            skillRuntimeRule: 'conversion',
            strictSkillChain: true,
          }),
          '回答尽量简洁，中文输出。',
          buildAvailableSkillsPrompt(),
        ].join('\n')
    const systemPrompt = input.systemPromptAppend?.trim()
      ? `${baseSystemPrompt}\n\n${input.systemPromptAppend.trim()}`
      : baseSystemPrompt
    const configKey = JSON.stringify({
      allowedWriteTools: input.allowedWriteTools,
      mode: input.mode,
      modelId: model.id,
      roots,
      systemPrompt,
      thinkingEnabled: input.thinkingEnabled === true,
      toolNames,
    })
    const existing = this.runtimeSessions.get(input.sessionId)
    const busyCount = this.busySessionCounts.get(input.sessionId) ?? 0
    if (existing?.configKey === configKey && busyCount === 0) {
      this.busySessionCounts.set(input.sessionId, 1)
      return {
        ...existing,
        reused: true,
      }
    }

    const repo = new InMemorySessionRepo()
    const harnessSession = await repo.create({ id: input.sessionId })
    const historyMessages = this.agentSessionStore.listMessages(input.sessionId)
    for (const message of historyMessages) {
      await harnessSession.appendMessage(message)
    }
    const harness = new AgentHarness({
      activeToolNames: toolNames,
      env: new NodeExecutionEnv({ cwd: process.cwd() }),
      getApiKeyAndHeaders: async () => (apiKey ? { apiKey } : undefined),
      model,
      session: harnessSession,
      systemPrompt,
      thinkingLevel: input.thinkingEnabled ? 'medium' : 'off',
      tools,
    })
    const runtimeSession: ChatHarnessSession = {
      configKey,
      harness,
      historyMessageCount: historyMessages.length,
      reused: false,
      toolNames,
    }
    this.runtimeSessions.set(input.sessionId, runtimeSession)
    this.busySessionCounts.set(input.sessionId, busyCount + 1)
    return runtimeSession
  }

  private buildWikiSystemPrompt(): string {
    const parts = [
      '你是 Doiy Wiki 助手。',
      '你只能基于现有 Wiki 页面回答，不要把回答建立在知识库检索上。',
      '回答应结构化、简洁、中文输出。',
      '可以使用 wiki_list、wiki_read 查看已有页面。',
    ]
    const wikiIndexContext = loadWikiIndexContext()
    if (wikiIndexContext) {
      parts.push('', '## 当前 Wiki 索引', wikiIndexContext)
    }
    return parts.join('\n')
  }
}
