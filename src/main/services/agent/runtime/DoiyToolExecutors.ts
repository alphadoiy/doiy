import { validateToolArguments, type ToolResultMessage } from '@earendil-works/pi-ai'
import type { AgentTool, AgentToolResult } from '@earendil-works/pi-agent-core'
import { stringifyPreview } from '@/shared/textPreview'
import type { DoiyToolFactoryContext, DoiyToolRegistry } from '../tools/registry'
import type {
  DoiyAgentEvent,
  DoiyAgentInstruction,
  DoiyAgentState,
  DoiyActivatedSkillContext,
  DoiyInstructionExecutor,
  DoiyToolCall,
  DoiyToolResult,
} from './types'

export interface DoiyToolExecutorsOptions {
  registry: DoiyToolRegistry
  factoryContext: DoiyToolFactoryContext
  tools: AgentTool[]
  abortSignal?: AbortSignal
  onEvent?: (event: DoiyAgentEvent) => void
  now?: () => number
}

function event(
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

function safeError(error: unknown): { code: string; message: string } {
  return {
    code: 'DOIY_TOOL_EXECUTION_FAILED',
    message: error instanceof Error ? error.message : String(error),
  }
}

function normalizeToolArguments(tool: AgentTool, toolCall: DoiyToolCall): unknown {
  const preparedArguments = tool.prepareArguments ? tool.prepareArguments(toolCall.arguments) : toolCall.arguments
  return validateToolArguments(tool, {
    arguments: preparedArguments as Record<string, unknown>,
    id: toolCall.id,
    name: toolCall.name,
    type: 'toolCall',
  })
}

function createErrorToolResult(message: string): AgentToolResult<unknown> {
  return {
    content: [{ type: 'text', text: message }],
    details: {},
  }
}

function isAgentToolResult(value: unknown): value is AgentToolResult<unknown> {
  return Boolean(
    value &&
      typeof value === 'object' &&
      'content' in value &&
      Array.isArray((value as { content?: unknown }).content),
  )
}

function toDoiyToolResult(
  toolCall: DoiyToolCall,
  ok: boolean,
  result?: AgentToolResult<unknown>,
  error?: { code: string; message: string },
): DoiyToolResult {
  return {
    error,
    ok,
    result,
    toolCallId: toolCall.id,
    toolName: toolCall.name,
  }
}

function toToolResultMessage(
  toolCall: DoiyToolCall,
  toolResult: DoiyToolResult,
  timestamp: number,
): ToolResultMessage {
  const result = isAgentToolResult(toolResult.result)
    ? toolResult.result
    : createErrorToolResult(toolResult.error?.message ?? 'Tool execution failed')
  return {
    content: result.content,
    details: result.details,
    isError: !toolResult.ok,
    role: 'toolResult',
    timestamp,
    toolCallId: toolCall.id,
    toolName: toolCall.name,
  }
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null
}

function activatedSkillsFromState(state: DoiyAgentState): DoiyActivatedSkillContext[] {
  const value = state.metadata?.activatedSkills
  if (!Array.isArray(value)) return []
  return value.filter((item): item is DoiyActivatedSkillContext => {
    const record = asRecord(item)
    return Boolean(record && typeof record.slug === 'string' && typeof record.name === 'string')
  })
}

function addActivatedSkill(
  state: DoiyAgentState,
  result: DoiyToolResult,
  now: () => number,
): Record<string, unknown> | undefined {
  if (result.toolName !== 'skill_read') return state.metadata
  const agentResult = isAgentToolResult(result.result) ? result.result : null
  const details = asRecord(agentResult?.details)
  const slug = typeof details?.slug === 'string' ? details.slug : undefined
  const name = typeof details?.name === 'string' ? details.name : slug
  if (!slug || !name) return state.metadata
  const description = typeof details?.description === 'string' ? details.description : undefined
  const activated = { slug, name, description, activatedAt: now() } satisfies DoiyActivatedSkillContext
  const previous = activatedSkillsFromState(state).filter((skill) => skill.slug !== slug)
  return {
    ...state.metadata,
    activatedSkills: [...previous, activated],
  }
}

async function mapWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  mapper: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results: R[] = new Array(items.length)
  let nextIndex = 0

  async function worker(): Promise<void> {
    while (nextIndex < items.length) {
      const index = nextIndex
      nextIndex += 1
      results[index] = await mapper(items[index], index)
    }
  }

  const workerCount = Math.max(1, Math.min(concurrency, items.length))
  await Promise.all(Array.from({ length: workerCount }, () => worker()))
  return results
}

export function createDoiyToolExecutors(options: DoiyToolExecutorsOptions): Pick<
  Record<DoiyAgentInstruction['type'], DoiyInstructionExecutor>,
  'call_tool' | 'call_tools_batch'
> {
  const now = options.now ?? (() => Date.now())
  const toolMap = new Map(options.tools.map((tool) => [tool.name, tool]))
  const pushEvent = (events: DoiyAgentEvent[], state: DoiyAgentState, type: DoiyAgentEvent['type'], payload?: unknown) => {
    const nextEvent = event(state, type, payload, now)
    events.push(nextEvent)
    options.onEvent?.(nextEvent)
  }

  type ToolExecution = {
    result?: DoiyToolResult
    events: DoiyAgentEvent[]
  }

  const executeOne = async (
    toolCall: DoiyToolCall,
    state: DoiyAgentState,
  ): Promise<ToolExecution> => {
    const tool = toolMap.get(toolCall.name)
    const events: DoiyAgentEvent[] = []
    pushEvent(events, state, 'tool_call_started', toolCall)

    if (!tool) {
      const result = toDoiyToolResult(
        toolCall,
        false,
        undefined,
        {
          code: 'DOIY_TOOL_NOT_AVAILABLE',
          message: `Tool is not active in this runtime: ${toolCall.name}`,
        },
      )
      pushEvent(events, state, 'tool_call_completed', result)
      return { events, result }
    }

    try {
      const args = normalizeToolArguments(tool, toolCall)
      const rawResult = await tool.execute(toolCall.id, args as never, options.abortSignal)
      const result = toDoiyToolResult(toolCall, true, rawResult)
      pushEvent(events, state, 'tool_call_completed', result)
      return {
        events,
        result,
      }
    } catch (error) {
      const result = toDoiyToolResult(toolCall, false, undefined, safeError(error))
      pushEvent(events, state, 'tool_call_completed', result)
      return { events, result }
    }
  }

  const callTool: DoiyInstructionExecutor = async (instruction, state, context) => {
    if (instruction.type !== 'call_tool') return { state }
    const { result, events } = await executeOne(instruction.payload.toolCall, state)
    if (!result) throw new Error('DOIY_TOOL_EXECUTION_FAILED: Tool execution did not return a result.')
    const nextState: DoiyAgentState = {
      ...state,
      activeToolCalls: {
        ...state.activeToolCalls,
        [result.toolCallId]: {
          error: result.error,
          inputPreview: stringifyPreview(instruction.payload.toolCall.arguments),
          outputPreview: result.result ? stringifyPreview(result.result) : undefined,
          startedAt: state.activeToolCalls[result.toolCallId]?.startedAt ?? now(),
          status: result.ok ? 'succeeded' : 'failed',
          toolCallId: result.toolCallId,
          toolName: result.toolName,
          updatedAt: now(),
        },
      },
      messages: [...state.messages, toToolResultMessage(instruction.payload.toolCall, result, now())],
      metadata: addActivatedSkill(state, result, now),
      phase: 'tool_result',
      runtimeStatus: 'running',
      status: 'running',
      toolResults: [...state.toolResults, result],
      usage: {
        ...state.usage,
        toolCallCount: state.usage.toolCallCount + 1,
      },
      updatedAt: now(),
    }
    return {
      events,
      nextContext: {
        operationId: context.operationId,
        phase: 'tool_result',
        payload: { result },
      },
      state: nextState,
    }
  }

  const callToolsBatch: DoiyInstructionExecutor = async (instruction, state, context) => {
    if (instruction.type !== 'call_tools_batch') return { state }
    const concurrency = instruction.payload.concurrency ?? 4
    const executions = await mapWithConcurrency(
      instruction.payload.toolCalls,
      concurrency,
      async (toolCall) => executeOne(toolCall, state),
    )
    const results = executions.map((item) => {
      if (!item.result) throw new Error('DOIY_TOOL_EXECUTION_FAILED: Tool execution did not return a result.')
      return item.result
    })
    const events = executions.flatMap((item) => item.events)
    const toolResultMessages = results.map((result, index) =>
      toToolResultMessage(instruction.payload.toolCalls[index], result, now()),
    )
    const nextState: DoiyAgentState = {
      ...state,
      activeToolCalls: results.reduce((acc, result, index) => {
        const toolCall = instruction.payload.toolCalls[index]
        acc[result.toolCallId] = {
          error: result.error,
          inputPreview: stringifyPreview(toolCall.arguments),
          outputPreview: result.result ? stringifyPreview(result.result) : undefined,
          startedAt: state.activeToolCalls[result.toolCallId]?.startedAt ?? now(),
          status: result.ok ? 'succeeded' : 'failed',
          toolCallId: result.toolCallId,
          toolName: result.toolName,
          updatedAt: now(),
        }
        return acc
      }, { ...state.activeToolCalls }),
      messages: [...state.messages, ...toolResultMessages],
      metadata: results.reduce((metadata, result) => addActivatedSkill({ ...state, metadata }, result, now), state.metadata),
      phase: 'tools_batch_result',
      runtimeStatus: 'running',
      status: 'running',
      toolResults: [...state.toolResults, ...results],
      usage: {
        ...state.usage,
        toolCallCount: state.usage.toolCallCount + results.length,
      },
      updatedAt: now(),
    }
    return {
      events,
      nextContext: {
        operationId: context.operationId,
        phase: 'tools_batch_result',
        payload: { results },
      },
      state: nextState,
    }
  }

  return {
    call_tool: callTool,
    call_tools_batch: callToolsBatch,
  }
}
