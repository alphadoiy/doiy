import type { AfterToolCallResult, AgentEvent, AgentMessage } from '@earendil-works/pi-agent-core'
import type {
  AgentCitation,
  ArtifactRef,
  ChatMessagePart,
  ChatToolApproval,
  PiAgentMessageSnapshot,
  PiAgentStreamEvent,
  PiToolApprovalRequest,
} from '@/shared/ipc'
import { truncateText } from '@/shared/textPreview'

export function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value))
}

const TOOL_NAME_PATTERN = /^[A-Za-z0-9_-]+$/

export function toolCallStartBlockReason(toolName: string, activeToolNames: ReadonlySet<string>): string | undefined {
  const normalized = toolName.trim()
  if (!normalized) {
    return '模型生成了空工具名，已停止本轮执行。'
  }
  if (!TOOL_NAME_PATTERN.test(normalized)) {
    return `模型生成了非法工具名「${truncateText(normalized, 120)}」。请使用本轮可用工具名，并把路径或参数放入工具参数中。`
  }
  if (activeToolNames.size > 0 && !activeToolNames.has(normalized)) {
    return `模型请求了未注册工具「${truncateText(normalized, 120)}」。请改用本轮可用工具。`
  }
  return undefined
}

function isArtifactRef(value: unknown): value is ArtifactRef {
  if (!isRecord(value)) return false
  return typeof value.id === 'string'
    && typeof value.title === 'string'
    && typeof value.path === 'string'
    && typeof value.kind === 'string'
    && typeof value.mimeType === 'string'
    && typeof value.fileSize === 'number'
    && typeof value.updatedAt === 'number'
}

export function extractArtifactsFromToolResult(result: unknown): ArtifactRef[] {
  const root = isRecord(result) ? result : null
  const details = isRecord(root?.details) ? root.details : null
  const direct = Array.isArray(root?.artifacts) ? root.artifacts : null
  const nested = Array.isArray(details?.artifacts) ? details.artifacts : null
  return [...(direct ?? []), ...(nested ?? [])]
    .filter(isArtifactRef)
    .filter((artifact, index, all) => all.findIndex((item) => item.path === artifact.path) === index)
}

export function toChatToolApproval(request: PiToolApprovalRequest): ChatToolApproval {
  return {
    approvalId: request.approvalId,
    kind: request.kind,
    details: request.details,
    reason: request.reason,
    riskLevel: request.riskLevel,
    status: 'pending',
    toolCallId: request.toolCallId,
    toolName: request.toolName,
  }
}

export function toCitationPart(citation: AgentCitation): Extract<ChatMessagePart, { type: 'citation' }> {
  const title = citation.documentName ?? citation.documentId
  return {
    type: 'citation',
    title,
    documentId: citation.documentId,
    documentName: citation.documentName,
    startOffset: citation.startOffset,
    endOffset: citation.endOffset,
    offsetScope: citation.offsetScope,
    page: citation.page,
    paragraph: citation.paragraph,
    quote: citation.quote,
  }
}

export function formatPiValue(value: unknown): string | undefined {
  if (value === undefined || value === null) return undefined
  if (typeof value === 'string') return value
  try {
    return JSON.stringify(value)
  } catch {
    return String(value)
  }
}

function shellResultFailure(details: unknown): string | null {
  const record = isRecord(details) ? details : null
  if (!record) return null
  if (record.failed === true || record.ok === false) {
    return typeof record.errorSummary === 'string' && record.errorSummary.trim()
      ? record.errorSummary.trim()
      : 'shell command failed'
  }
  const status = typeof record.status === 'string' ? record.status : ''
  const exitCode = typeof record.exitCode === 'number' ? record.exitCode : null
  if (status === 'failed' || status === 'terminated' || (exitCode !== null && exitCode !== 0)) {
    const stderr = typeof record.stderr === 'string' ? record.stderr.trim() : ''
    return [
      status === 'failed' ? 'process failed to start or crashed' : null,
      status === 'terminated' ? 'process terminated' : null,
      exitCode !== null && exitCode !== 0 ? `exit code ${exitCode}` : null,
      stderr ? stderr.split(/\r?\n/).slice(-4).join('\n') : null,
    ].filter(Boolean).join('\n')
  }
  return null
}

export function shellFailureAfterToolCall(toolName: string, result: unknown): AfterToolCallResult | undefined {
  if (toolName !== 'shell' && toolName !== 'skill_action_run') return undefined
  const toolResult = isRecord(result) ? result : null
  const details = toolResult?.details
  const errorSummary = shellResultFailure(details)
  if (!errorSummary) return undefined
  const patchedDetails = isRecord(details)
    ? { ...details, ok: false, failed: true, errorSummary }
    : { ok: false, failed: true, errorSummary }
  return {
    details: patchedDetails,
    isError: true,
    content: [{ type: 'text', text: JSON.stringify(patchedDetails) }],
  }
}

export function readPiToolOutput(result: unknown): string | undefined {
  const record = isRecord(result) ? result : null
  const content = Array.isArray(record?.content) ? record.content : []
  const text = content
    .map((item) => {
      const part = isRecord(item) ? item : null
      return part?.type === 'text' && typeof part.text === 'string' ? part.text : ''
    })
    .filter(Boolean)
    .join('\n')
  return text || formatPiValue(result)
}

function readPiThinkingText(part: Record<string, unknown>): string {
  if (typeof part.thinking === 'string') return part.thinking
  if (typeof part.text === 'string') return part.text
  return ''
}

export function piAssistantMessageContentParts(message: PiAgentMessageSnapshot): ChatMessagePart[] {
  const record = isRecord(message) ? message : null
  if (record?.role !== 'assistant') return []
  const content = Array.isArray(record.content) ? record.content : []
  let thinkingIndex = 0
  let textIndex = 0
  return content.flatMap((item): ChatMessagePart[] => {
    const part = isRecord(item) ? item : null
    if (!part) return []
    if (part.type === 'text' && typeof part.text === 'string' && part.text) {
      textIndex += 1
      return [{ type: 'text', partId: `text-${textIndex}`, text: part.text }]
    }
    if (part.type === 'thinking') {
      const text = readPiThinkingText(part)
      if (!text) return []
      thinkingIndex += 1
      return [{ type: 'thinking', partId: `thinking-${thinkingIndex}`, text }]
    }
    return []
  })
}

export function readPiAssistantStopReason(message: PiAgentMessageSnapshot): string | null {
  const record = isRecord(message) ? message : null
  return typeof record?.stopReason === 'string' ? record.stopReason : null
}

export function readPiAssistantError(message: PiAgentMessageSnapshot): string | null {
  const record = isRecord(message) ? message : null
  if (record?.role !== 'assistant') return null
  if (typeof record.errorMessage === 'string' && record.errorMessage.trim()) {
    return record.errorMessage.trim()
  }
  if (record.stopReason === 'error') {
    return 'Model request failed without an error message.'
  }
  return null
}

function toPiMessageSnapshot(message: AgentMessage): PiAgentMessageSnapshot {
  return message as unknown as PiAgentMessageSnapshot
}

function toPiMessageSnapshots(messages: AgentMessage[]): PiAgentMessageSnapshot[] {
  return messages.map(toPiMessageSnapshot)
}

export function toPiAgentStreamEvent(event: AgentEvent): PiAgentStreamEvent {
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
