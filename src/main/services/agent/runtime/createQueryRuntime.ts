import type { Model, SimpleStreamOptions } from '@earendil-works/pi-ai'
import type { AgentTool } from '@earendil-works/pi-agent-core'
import type { HybridSearchService } from '../../retrieval/HybridSearchService'
import { createDefaultToolRegistry } from '../tools'
import { DoiyAgentRuntime } from './DoiyAgentRuntime'
import { DoiyGeneralAgentBrain } from './DoiyGeneralAgentBrain'
import { createDoiyLlmExecutor } from './DoiyLlmExecutor'
import { createDoiyToolExecutors } from './DoiyToolExecutors'
import type { DoiyAgentEvent, DoiyAgentInstruction, DoiyAgentState, DoiyInstructionExecutor } from './types'

export interface CreateDoiyQueryRuntimeOptions {
  operationId: string
  roots: string[]
  messages?: unknown[]
  tools: AgentTool[]
  model: Model<any>
  apiKey?: string
  systemPrompt?: string
  streamOptions?: Omit<SimpleStreamOptions, 'apiKey' | 'signal'>
  maxSteps?: number
  metadata?: Record<string, unknown>
  getSearchService?: () => HybridSearchService
  allowedWriteTools?: string[]
  enableWriteTools?: boolean
  abortSignal?: AbortSignal
  onEvent?: (event: DoiyAgentEvent) => void
}

export function createDoiyQueryRuntime(options: CreateDoiyQueryRuntimeOptions): {
  runtime: DoiyAgentRuntime
  initialState: DoiyAgentState
  executors: Partial<Record<DoiyAgentInstruction['type'], DoiyInstructionExecutor>>
} {
  const registry = createDefaultToolRegistry()
  const brain = new DoiyGeneralAgentBrain({
    activeToolNames: options.tools.map((tool) => tool.name),
    toolRegistry: registry,
  })
  const factoryContext = {
    allowedWriteTools: options.allowedWriteTools,
    enableWriteTools: options.enableWriteTools,
    getSearchService: options.getSearchService,
    roots: options.roots,
  }
  const toolExecutors = createDoiyToolExecutors({
    abortSignal: options.abortSignal,
    factoryContext,
    onEvent: options.onEvent,
    registry,
    tools: options.tools,
  })
  const llmExecutor = createDoiyLlmExecutor({
    abortSignal: options.abortSignal,
    apiKey: options.apiKey,
    model: options.model,
    onEvent: options.onEvent,
    streamOptions: options.streamOptions,
    systemPrompt: options.systemPrompt,
    tools: options.tools,
  })
  const executors: Partial<Record<DoiyAgentInstruction['type'], DoiyInstructionExecutor>> = {
    ...toolExecutors,
    call_llm: llmExecutor,
  }
  const initialState = DoiyAgentRuntime.createInitialState({
    maxSteps: options.maxSteps,
    messages: options.messages,
    metadata: options.metadata,
    operationId: options.operationId,
  })

  return {
    executors,
    initialState,
    runtime: new DoiyAgentRuntime(brain, { executors, onEvent: options.onEvent }),
  }
}
