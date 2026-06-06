import type { App } from 'electron'
import type { AssistantMessage as PiAssistantMessage, Message, UserMessage as PiUserMessage } from '@earendil-works/pi-ai'
import { type AgentEvent, type AgentMessage, AgentHarness, InMemorySessionRepo } from '@earendil-works/pi-agent-core'
import { NodeExecutionEnv } from '@earendil-works/pi-agent-core/node'
import type { AgentStreamEventKind, AgentStreamEventPayloadMap, PiAgentMessageSnapshot, PiAgentStreamEvent } from '@/shared/ipc'
import { stringifyPreview, truncateText } from '@/shared/textPreview'
import { isAgentEvent } from '../agent/agentHarnessEvents'
import { resolveModelConfig } from '../agent/PiModelResolver'
import { resolveThinkingLevel } from '../agent/reasoning'
import { buildWikiTools } from '../agent/tools'
import type { AgentQueryResult } from '../agent/types'
import { getLogger } from '../logging/LoggerService'
import { createWikiError } from './WikiSourceService'

const logger = getLogger('wiki.agent')
const MAX_LOG_CHARS = 4000

type AgentQueryStreamEvent = {
  [K in AgentStreamEventKind]: {
    kind: K
    payload: AgentStreamEventPayloadMap[K]
  }
}[AgentStreamEventKind]

type ExecuteWikiOptions = {
  abortSignal?: AbortSignal
  onEvent?: (event: AgentQueryStreamEvent) => void
  systemPrompt: string
  modelId?: string
  thinkingEnabled?: boolean
  allowWrite?: boolean
  modelMessages?: Array<{
    role: 'system' | 'user' | 'assistant'
    content: string
  }>
}

type ModelMessageInput = { role: 'system' | 'user' | 'assistant'; content: string }

function clipForLog(value: string): string {
  return truncateText(value, MAX_LOG_CHARS)
}

function extractAssistantErrorMessage(message: unknown): string | null {
  if (!message || typeof message !== 'object') return null
  if (!('role' in message) || message.role !== 'assistant') return null
  if (!('errorMessage' in message) || typeof message.errorMessage !== 'string') return null
  const text = message.errorMessage.trim()
  return text || null
}

function toPiMessageSnapshot(message: AgentMessage): PiAgentMessageSnapshot {
  return message as unknown as PiAgentMessageSnapshot
}

function toPiMessageSnapshots(messages: AgentMessage[]): PiAgentMessageSnapshot[] {
  return messages.map(toPiMessageSnapshot)
}

function toPiAgentStreamEvent(event: AgentEvent): PiAgentStreamEvent {
  switch (event.type) {
    case 'agent_start':
      return { type: 'agent_start' }
    case 'agent_end':
      return { type: 'agent_end', messages: toPiMessageSnapshots(event.messages) }
    case 'turn_start':
      return { type: 'turn_start' }
    case 'turn_end':
      return { type: 'turn_end', message: toPiMessageSnapshot(event.message), toolResults: toPiMessageSnapshots(event.toolResults) }
    case 'message_start':
      return { type: 'message_start', message: toPiMessageSnapshot(event.message) }
    case 'message_update':
      return {
        type: 'message_update',
        assistantMessageEvent: event.assistantMessageEvent as unknown as { type: string; [key: string]: unknown },
        message: toPiMessageSnapshot(event.message),
      }
    case 'message_end':
      return { type: 'message_end', message: toPiMessageSnapshot(event.message) }
    case 'tool_execution_start':
      return { type: 'tool_execution_start', args: event.args, toolCallId: event.toolCallId, toolName: event.toolName }
    case 'tool_execution_update':
      return {
        type: 'tool_execution_update',
        args: event.args,
        partialResult: event.partialResult,
        toolCallId: event.toolCallId,
        toolName: event.toolName,
      }
    case 'tool_execution_end':
      return {
        type: 'tool_execution_end',
        isError: event.isError,
        result: event.result,
        toolCallId: event.toolCallId,
        toolName: event.toolName,
      }
  }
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

export class WikiAgentEngine {
  constructor(private readonly app: App) {}

  async execute(question: string, runId: string, options: ExecuteWikiOptions): Promise<AgentQueryResult> {
    const trimmedQuestion = question.trim()
    if (!trimmedQuestion) {
      throw createWikiError('WIKI_QUERY_REQUIRED', 'Question is required.')
    }

    options.onEvent?.({
      kind: 'agent.query.meta',
      payload: { citations: [] },
    })

    const modelMessages: ModelMessageInput[] = options.modelMessages?.length
      ? options.modelMessages
      : [{ role: 'user', content: trimmedQuestion }]
    const messages = normalizeModelMessages(modelMessages)
    const tools = buildWikiTools({ allowWrite: options.allowWrite === true })
    const toolNames = tools.map((tool) => tool.name)

    logger.info({
      runId,
      allowWrite: options.allowWrite === true,
      toolNames,
      requestedModel: options.modelId,
      system: clipForLog(options.systemPrompt),
      messageCount: messages.length,
      messages: messages.map((message) => ({ role: message.role, content: clipForLog(message.content) })),
    }, 'wiki model request')

    const { model, apiKey } = resolveModelConfig(this.app, options.modelId)
    if (!apiKey) {
      throw createWikiError('WIKI_MODEL_NOT_CONFIGURED', '聊天模型未配置，请先到设置页填写模型 ID。')
    }

    const promptIndex = (() => {
      for (let index = messages.length - 1; index >= 0; index -= 1) {
        if (messages[index]?.role === 'user') return index
      }
      return -1
    })()
    const promptContent = promptIndex >= 0 ? messages[promptIndex].content : trimmedQuestion
    const seedMessages = promptIndex >= 0 ? messages.filter((_, index) => index !== promptIndex) : messages
    const piMessages: Message[] = []
    let syntheticTimestamp = Date.now()
    for (const message of seedMessages) {
      if (message.role === 'system') continue
      if (message.role === 'user') {
        piMessages.push({ role: 'user', content: message.content, timestamp: syntheticTimestamp++ } satisfies PiUserMessage)
      } else {
        piMessages.push({
          role: 'assistant',
          content: [{ type: 'text', text: message.content }],
          api: model.api,
          provider: model.provider,
          model: model.id,
          usage: {
            input: 0,
            output: 0,
            cacheRead: 0,
            cacheWrite: 0,
            totalTokens: 0,
            cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
          },
          stopReason: 'stop',
          timestamp: syntheticTimestamp++,
        } satisfies PiAssistantMessage)
      }
    }

    const sessionRepo = new InMemorySessionRepo()
    const harnessSession = await sessionRepo.create({ id: runId })
    for (const message of piMessages) {
      await harnessSession.appendMessage(message)
    }
    const harness = new AgentHarness({
      activeToolNames: toolNames,
      env: new NodeExecutionEnv({ cwd: process.cwd() }),
      getApiKeyAndHeaders: async () => ({ apiKey }),
      model,
      session: harnessSession,
      systemPrompt: options.systemPrompt,
      thinkingLevel: resolveThinkingLevel(model, options.thinkingEnabled) ?? 'off',
      tools,
    })
    const unsubscribeToolCall = harness.on('tool_call', async (event) => {
        logger.debug({
          runId,
          toolCallId: event.toolCallId,
          toolName: event.toolName,
          argsPreview: stringifyPreview(event.input),
        }, 'wiki before tool call')
        return undefined
    })

    let fullText = ''
    let hasToolEvent = false
    let modelErrorMessage: string | null = null

    const unsubscribe = harness.subscribe((event) => {
      if (!isAgentEvent(event)) return
      options.onEvent?.({ kind: 'agent.query.pi.event', payload: { event: toPiAgentStreamEvent(event) } })
      switch (event.type) {
        case 'message_update': {
          const aEvent = event.assistantMessageEvent
          if (aEvent.type === 'text_delta') {
            fullText += aEvent.delta
          } else if (aEvent.type === 'toolcall_start' || aEvent.type === 'toolcall_delta' || aEvent.type === 'toolcall_end') {
            hasToolEvent = true
          }
          break
        }
        case 'tool_execution_end': {
          hasToolEvent = true
          break
        }
        case 'message_end':
        case 'turn_end':
          modelErrorMessage = extractAssistantErrorMessage(event.message) ?? modelErrorMessage
          break
        default:
          break
      }
    })

    let abortHandler: (() => void) | null = null
    if (options.abortSignal) {
      abortHandler = () => { void harness.abort() }
      options.abortSignal.addEventListener('abort', abortHandler, { once: true })
    }

    try {
      await harness.prompt(promptContent)
      await harness.waitForIdle()
    } finally {
      if (abortHandler) options.abortSignal?.removeEventListener('abort', abortHandler)
      unsubscribe()
      unsubscribeToolCall()
    }

    if (modelErrorMessage) {
      throw createWikiError('WIKI_MODEL_API_ERROR', modelErrorMessage)
    }

    const trimmedText = fullText.trim()
    if (!trimmedText && !hasToolEvent) {
      throw createWikiError('WIKI_EMPTY_RESPONSE', 'No text delta or tool events were emitted.')
    }

    const answer = trimmedText || '已完成 Wiki 操作。'
    logger.info({ runId, answerLength: answer.length, hasToolEvent }, 'wiki model response completed')

    return {
      answer,
      citations: [],
      runId,
    }
  }
}
