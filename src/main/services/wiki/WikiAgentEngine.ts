import type { App } from 'electron'
import type { AssistantMessage as PiAssistantMessage, Message, UserMessage as PiUserMessage } from '@mariozechner/pi-ai'
import { Agent } from '@mariozechner/pi-agent-core'
import type { AgentEvent, AgentMessage } from '@mariozechner/pi-agent-core'
import type { AgentStreamEventKind, AgentStreamEventPayloadMap } from '@/shared/ipc'
import { resolveModelConfig } from '../agent/PiModelResolver'
import { buildWikiTools } from '../agent/tools'
import type { AgentQueryResult } from '../agent/types'
import { getLogger } from '../logging/LoggerService'
import { createWikiError } from './WikiSourceService'

const logger = getLogger('wiki.agent')
const MAX_LOG_CHARS = 4000
const MAX_TOOL_PREVIEW_CHARS = 1600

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
  allowWrite?: boolean
  modelMessages?: Array<{
    role: 'system' | 'user' | 'assistant'
    content: string
  }>
}

type ModelMessageInput = { role: 'system' | 'user' | 'assistant'; content: string }

function clipForLog(value: string): string {
  if (value.length <= MAX_LOG_CHARS) return value
  return `${value.slice(0, MAX_LOG_CHARS)}…`
}

function limitPreview(value: string): string {
  if (value.length <= MAX_TOOL_PREVIEW_CHARS) return value
  return `${value.slice(0, MAX_TOOL_PREVIEW_CHARS)}…`
}

function stringifyPreview(value: unknown): string {
  if (typeof value === 'string') return limitPreview(value)
  try {
    return limitPreview(JSON.stringify(value, null, 2))
  } catch {
    return '[unserializable result]'
  }
}

function extractAssistantErrorMessage(message: unknown): string | null {
  if (!message || typeof message !== 'object') return null
  if (!('role' in message) || message.role !== 'assistant') return null
  if (!('errorMessage' in message) || typeof message.errorMessage !== 'string') return null
  const text = message.errorMessage.trim()
  return text || null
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

    const piMessages: Message[] = []
    let syntheticTimestamp = Date.now()
    for (const message of messages) {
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

    const agent = new Agent({
      initialState: {
        systemPrompt: options.systemPrompt,
        model,
        tools,
        messages: piMessages,
      },
      convertToLlm: (agentMessages: AgentMessage[]): Message[] => {
        return agentMessages.filter((message): message is Message =>
          typeof message === 'object'
          && message !== null
          && 'role' in message
          && (message.role === 'user' || message.role === 'assistant' || message.role === 'toolResult'),
        )
      },
      getApiKey: async () => apiKey,
      toolExecution: 'parallel',
      beforeToolCall: async ({ toolCall, args }) => {
        logger.debug({
          runId,
          toolCallId: toolCall.id,
          toolName: toolCall.name,
          argsPreview: stringifyPreview(args),
        }, 'wiki before tool call')
        return undefined
      },
    })

    let fullText = ''
    const toolTimestamps = new Map<string, number>()
    let hasToolEvent = false
    let modelErrorMessage: string | null = null

    agent.subscribe((event: AgentEvent) => {
      switch (event.type) {
        case 'message_update': {
          const aEvent = event.assistantMessageEvent
          if (aEvent.type === 'text_delta') {
            fullText += aEvent.delta
            options.onEvent?.({ kind: 'agent.query.delta', payload: { delta: aEvent.delta, fullText } })
          } else if (aEvent.type === 'toolcall_start') {
            hasToolEvent = true
            const partialCall = aEvent.partial.content[aEvent.contentIndex]
            const toolName = partialCall?.type === 'toolCall' ? partialCall.name : 'unknown'
            const toolCallId = partialCall?.type === 'toolCall' ? partialCall.id : `idx-${aEvent.contentIndex}`
            toolTimestamps.set(toolCallId, Date.now())
            options.onEvent?.({
              kind: 'agent.query.tool.start',
              payload: { toolCallId, toolName, state: 'input-streaming', inputPreview: '', startedAt: Date.now() },
            })
          } else if (aEvent.type === 'toolcall_delta') {
            hasToolEvent = true
            const partialCall = aEvent.partial.content[aEvent.contentIndex]
            const toolName = partialCall?.type === 'toolCall' ? partialCall.name : 'unknown'
            const toolCallId = partialCall?.type === 'toolCall' ? partialCall.id : `idx-${aEvent.contentIndex}`
            const argsPreview = partialCall?.type === 'toolCall' ? stringifyPreview(partialCall.arguments ?? {}) : ''
            options.onEvent?.({
              kind: 'agent.query.tool.delta',
              payload: { toolCallId, toolName, state: 'input-streaming', delta: aEvent.delta, inputPreview: argsPreview, startedAt: toolTimestamps.get(toolCallId) },
            })
          } else if (aEvent.type === 'toolcall_end') {
            hasToolEvent = true
            const call = aEvent.toolCall
            options.onEvent?.({
              kind: 'agent.query.tool.start',
              payload: { toolCallId: call.id, toolName: call.name, state: 'input-available', inputPreview: stringifyPreview(call.arguments), startedAt: toolTimestamps.get(call.id) },
            })
          }
          break
        }
        case 'tool_execution_end': {
          hasToolEvent = true
          const startedAt = toolTimestamps.get(event.toolCallId)
          const finishedAt = Date.now()
          if (event.isError) {
            const errorMessage = event.result?.content?.[0]?.type === 'text' ? event.result.content[0].text : 'Tool execution failed'
            options.onEvent?.({
              kind: 'agent.query.tool.error',
              payload: {
                toolCallId: event.toolCallId,
                toolName: event.toolName,
                state: 'error',
                inputPreview: '',
                startedAt,
                finishedAt,
                error: { code: 'AGENT_TOOL_FAILED', message: errorMessage },
              },
            })
          } else {
            const outputPreview = event.result?.content?.[0]?.type === 'text' ? limitPreview(event.result.content[0].text) : ''
            options.onEvent?.({
              kind: 'agent.query.tool.complete',
              payload: {
                toolCallId: event.toolCallId,
                toolName: event.toolName,
                state: 'result',
                inputPreview: '',
                outputPreview,
                result: event.result,
                startedAt,
                finishedAt,
              },
            })
          }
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
      abortHandler = () => agent.abort()
      options.abortSignal.addEventListener('abort', abortHandler, { once: true })
    }

    try {
      await agent.continue()
      await agent.waitForIdle()
    } finally {
      if (abortHandler) options.abortSignal?.removeEventListener('abort', abortHandler)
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

