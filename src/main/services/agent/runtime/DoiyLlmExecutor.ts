import {
  streamSimple,
  type AssistantMessage,
  type AssistantMessageEvent,
  type Message,
  type Model,
  type SimpleStreamOptions,
  type ToolCall,
} from '@earendil-works/pi-ai'
import type { AgentTool } from '@earendil-works/pi-agent-core'
import type { DoiyAgentEvent, DoiyAgentState, DoiyInstructionExecutor } from './types'

export interface DoiyLlmExecutorOptions {
  model: Model<any>
  apiKey?: string
  systemPrompt?: string
  tools: AgentTool[]
  abortSignal?: AbortSignal
  onEvent?: (event: DoiyAgentEvent) => void
  streamOptions?: Omit<SimpleStreamOptions, 'apiKey' | 'signal'>
  now?: () => number
}

function createEvent(
  state: DoiyAgentState,
  type: DoiyAgentEvent['type'],
  payload?: unknown,
  now: () => number = () => Date.now(),
): DoiyAgentEvent {
  return {
    operationId: state.operationId,
    payload,
    stepCount: state.stepCount,
    timestamp: now(),
    type,
  }
}

function isMessage(value: unknown): value is Message {
  return Boolean(
    value &&
      typeof value === 'object' &&
      'role' in value &&
      (
        (value as { role?: unknown }).role === 'user' ||
        (value as { role?: unknown }).role === 'assistant' ||
        (value as { role?: unknown }).role === 'toolResult'
      ),
  )
}

function toolCallsFromAssistant(message: AssistantMessage): ToolCall[] {
  return message.content.filter((part): part is ToolCall => part.type === 'toolCall')
}

function appendDelta(fullText: string, streamEvent: AssistantMessageEvent): string {
  return streamEvent.type === 'text_delta' ? `${fullText}${streamEvent.delta}` : fullText
}

function partialToolCall(streamEvent: Extract<AssistantMessageEvent, { type: 'toolcall_start' | 'toolcall_delta' }>): ToolCall | null {
  const part = streamEvent.partial.content[streamEvent.contentIndex]
  return part?.type === 'toolCall' ? part : null
}

function readUsageNumber(usage: unknown, key: string): number {
  if (!usage || typeof usage !== 'object') return 0
  const value = (usage as Record<string, unknown>)[key]
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null
}

function buildActivatedSkillsPrompt(state: DoiyAgentState): string {
  const value = state.metadata?.activatedSkills
  if (!Array.isArray(value) || value.length === 0) return ''
  const lines = value
    .map((item) => {
      const record = asRecord(item)
      const slug = typeof record?.slug === 'string' ? record.slug : ''
      const name = typeof record?.name === 'string' ? record.name : slug
      const description = typeof record?.description === 'string' && record.description.trim()
        ? ` - ${record.description.trim()}`
        : ''
      return slug ? `- ${name} (${slug})${description}` : ''
    })
    .filter(Boolean)
  if (lines.length === 0) return ''
  return [
    '<activated_skills>',
    ...lines,
    '</activated_skills>',
    'For selected skills, read SKILL.md and supporting files with normal file tools. Run any bundled scripts with shell according to the skill instructions, README, package manifest, or script --help output.',
  ].join('\n')
}

function withActivatedSkillsPrompt(systemPrompt: string | undefined, state: DoiyAgentState): string | undefined {
  const activated = buildActivatedSkillsPrompt(state)
  if (!activated) return systemPrompt
  return systemPrompt ? `${systemPrompt}\n\n${activated}` : activated
}

export function createDoiyLlmExecutor(options: DoiyLlmExecutorOptions): DoiyInstructionExecutor {
  const now = options.now ?? (() => Date.now())
  const pushEvent = (events: DoiyAgentEvent[], state: DoiyAgentState, type: DoiyAgentEvent['type'], payload?: unknown) => {
    const nextEvent = createEvent(state, type, payload, now)
    events.push(nextEvent)
    options.onEvent?.(nextEvent)
  }

  return async (instruction, state, context) => {
    if (instruction.type !== 'call_llm') return { state }

    const messages = state.messages.filter(isMessage)
    const stream = streamSimple(
      options.model,
      {
        messages,
        systemPrompt: withActivatedSkillsPrompt(options.systemPrompt, state),
        tools: options.tools,
      },
      {
        ...options.streamOptions,
        apiKey: options.apiKey,
        signal: options.abortSignal,
      },
    )

    const events: DoiyAgentEvent[] = []
    let fullText = ''
    let fullThinking = ''
    let finalMessage: AssistantMessage | null = null

    for await (const streamEvent of stream) {
      fullText = appendDelta(fullText, streamEvent)

      if (streamEvent.type === 'text_delta') {
        pushEvent(events, state, 'llm_delta', { delta: streamEvent.delta, fullText })
      }

      if (streamEvent.type === 'thinking_delta') {
        fullThinking += streamEvent.delta
        pushEvent(events, state, 'llm_thinking_delta', {
          delta: streamEvent.delta,
          fullText: fullThinking,
        })
      }

      if (streamEvent.type === 'toolcall_start') {
        const toolCall = partialToolCall(streamEvent)
        if (toolCall) {
          pushEvent(events, state, 'tool_call_detected', {
            arguments: toolCall.arguments,
            source: 'llm',
            toolCallId: toolCall.id,
            toolName: toolCall.name,
          })
        }
      }

      if (streamEvent.type === 'toolcall_delta') {
        const toolCall = partialToolCall(streamEvent)
        if (toolCall) {
          pushEvent(events, state, 'tool_call_delta', {
            arguments: toolCall.arguments,
            delta: streamEvent.delta,
            source: 'llm',
            toolCallId: toolCall.id,
            toolName: toolCall.name,
          })
        }
      }

      if (streamEvent.type === 'toolcall_end') {
        pushEvent(events, state, 'tool_call_detected', {
          toolCallId: streamEvent.toolCall.id,
          toolName: streamEvent.toolCall.name,
          arguments: streamEvent.toolCall.arguments,
          source: 'llm',
        })
      }

      if (streamEvent.type === 'done') {
        finalMessage = streamEvent.message
      }

      if (streamEvent.type === 'error') {
        finalMessage = streamEvent.error
      }
    }

    finalMessage = finalMessage ?? await stream.result()
    const content = fullText
    const toolCalls = toolCallsFromAssistant(finalMessage).map((toolCall) => ({
      arguments: toolCall.arguments,
      id: toolCall.id,
      name: toolCall.name,
    }))

    const nextState: DoiyAgentState = {
      ...state,
      messages: [...state.messages, finalMessage],
      phase: 'llm_result',
      runtimeStatus: finalMessage.stopReason === 'error' || finalMessage.stopReason === 'aborted' ? 'failed' : 'running',
      status: finalMessage.stopReason === 'error' || finalMessage.stopReason === 'aborted' ? 'error' : 'running',
      usage: {
        ...state.usage,
        inputTokens: state.usage.inputTokens + readUsageNumber(finalMessage.usage, 'input'),
        outputTokens: state.usage.outputTokens + readUsageNumber(finalMessage.usage, 'output'),
        totalTokens: state.usage.totalTokens + readUsageNumber(finalMessage.usage, 'totalTokens'),
      },
      updatedAt: now(),
      ...(finalMessage.errorMessage
        ? { error: { code: 'DOIY_LLM_ERROR', message: finalMessage.errorMessage } }
        : {}),
    }

    pushEvent(events, nextState, 'llm_completed', {
      content,
      finishReason: finalMessage.stopReason,
      toolCalls,
      usage: finalMessage.usage,
    })

    return {
      events,
      nextContext: {
        operationId: context.operationId,
        phase: finalMessage.stopReason === 'error' || finalMessage.stopReason === 'aborted'
          ? 'error'
          : 'llm_result',
        payload: {
          content,
          finishReason: finalMessage.stopReason,
          toolCalls,
          usage: finalMessage.usage,
        },
      },
      state: nextState,
    }
  }
}
