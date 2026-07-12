import type { App } from 'electron'
import type { ChatPipelineMode } from '@/shared/ipc'
import { loadChatModelSettings } from '../preferences/PreferenceService'
import { resolvePipeline } from '../chat/pipelines/PipelineRegistry'
import type { AgentQueryStreamEvent, ChatModelMessage } from '../chat/pipelines/types'
import type { AgentQueryResult } from './types'
import type { PiAgentStreamEvent, PiToolApprovalRequest } from '@/shared/ipc'

function normalizePipelineMode(value: unknown): ChatPipelineMode | null {
  return value === 'default' || value === 'knowledge' || value === 'wiki' ? value : null
}

function normalizeQueryMode(value: unknown): 'global' | 'focused' {
  return value === 'focused' ? 'focused' : 'global'
}

function normalizeContextDocumentIds(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined
  const ids = value.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
  return ids.length > 0 ? ids : undefined
}

type ExecutePipelineQueryTaskInput = {
  app: App
  payload: Record<string, unknown>
  runId: string
  abortSignal?: AbortSignal
  onEvent?: (event: AgentQueryStreamEvent) => void
  onPiEvent?: (event: PiAgentStreamEvent) => void
  onApprovalRequired?: (
    request: PiToolApprovalRequest,
  ) => Promise<{ approved: boolean; reason?: string }>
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
    contextDocumentIds: normalizeContextDocumentIds(input.payload.contextDocumentIds),
    contextMessages,
    modelId,
    queryMode: normalizeQueryMode(input.payload.mode),
    runId: input.runId,
    wikiWriteback: input.payload.wikiWriteback !== false,
    abortSignal: input.abortSignal,
    onApprovalRequired: input.onApprovalRequired,
    onEvent: (event) => input.onEvent?.(event),
    onPiEvent: input.onPiEvent,
  })

  return result
}
