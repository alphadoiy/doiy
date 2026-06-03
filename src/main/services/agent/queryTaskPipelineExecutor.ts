import type { App } from 'electron'
import type { ChatPipelineMode } from '@/shared/ipc'
import { loadChatModelSettings } from '../preferences/PreferenceService'
import { resolvePipeline } from '../chat/pipelines/PipelineRegistry'
import type { AgentQueryStreamEvent, ChatModelMessage } from '../chat/pipelines/types'
import type { AgentQueryResult } from './types'
import type { DoiyAgentEvent, DoiyAgentState, DoiyApprovalRequest } from './runtime'

function normalizePipelineMode(value: unknown): ChatPipelineMode | null {
  return value === 'default' || value === 'knowledge' || value === 'wiki' ? value : null
}

type ExecutePipelineQueryTaskInput = {
  app: App
  payload: Record<string, unknown>
  runId: string
  abortSignal?: AbortSignal
  onEvent?: (event: AgentQueryStreamEvent) => void
  onRuntimeEvent?: (event: DoiyAgentEvent) => void
  onApprovalRequired?: (
    request: DoiyApprovalRequest,
    state: DoiyAgentState,
  ) => Promise<{ approved: boolean; reason?: string } | { paused: true }>
}

export async function executePipelineQueryTask(
  input: ExecutePipelineQueryTaskInput,
): Promise<AgentQueryResult | null> {
  const pipelineMode = normalizePipelineMode(input.payload.pipelineMode)
  if (!pipelineMode) return null

  const question = String(input.payload.question ?? '').trim()
  if (!question) {
    throw new Error('Question is required.')
  }

  const modelId = String(input.payload.modelId ?? '').trim() || loadChatModelSettings(input.app).model.trim()
  if (!modelId) {
    throw new Error('聊天模型未配置，请先到设置页填写模型 ID。')
  }

  const contextMessages: ChatModelMessage[] = [{ role: 'user', content: question }]
  const pipeline = resolvePipeline(pipelineMode)
  const result = await pipeline.execute({
    question,
    contextMessages,
    modelId,
    runId: input.runId,
    wikiWriteback: input.payload.wikiWriteback !== false,
    abortSignal: input.abortSignal,
    onApprovalRequired: input.onApprovalRequired,
    onEvent: (event) => input.onEvent?.(event),
    onRuntimeEvent: input.onRuntimeEvent,
  })

  return result
}
