import type { ChatMessagePart } from '@/shared/ipc'

export type ChatStreamErrorDisposition =
  | { kind: 'complete'; code: string; message: string }
  | { kind: 'fail'; code: string; message: string }

type ClassifyChatStreamErrorInput = {
  error: unknown
  parts: ChatMessagePart[]
}

const RECOVERABLE_CODES = new Set([
  'AGENT_REQUIRES_CLARIFICATION',
  'MODEL_EMPTY_RESPONSE',
])

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function errorCode(error: unknown, message: string): string {
  const record = error && typeof error === 'object' ? error as { code?: unknown } : null
  if (typeof record?.code === 'string' && record.code.trim()) return record.code.trim()
  const match = message.match(/^([A-Z][A-Z0-9_]+):\s*/)
  return match?.[1] ?? 'CHAT_STREAM_FAILED'
}

function hasVisibleAssistantWork(parts: ChatMessagePart[]): boolean {
  return parts.some((part) => {
    if ((part.type === 'text' || part.type === 'thinking') && part.text.trim()) return true
    if (part.type === 'tool') return true
    if (part.type === 'citation') return true
    return false
  })
}

function userFacingRecoverableMessage(code: string, message: string): string {
  if (code === 'AGENT_REQUIRES_CLARIFICATION') {
    return '需要补充信息才能继续。请根据上面的上下文补充约束或目标后再发送。'
  }
  if (code === 'MODEL_EMPTY_RESPONSE') {
    return '模型本轮没有返回内容。请重试一次，或换一个更明确的请求。'
  }
  return message
}

export function classifyChatStreamError(input: ClassifyChatStreamErrorInput): ChatStreamErrorDisposition {
  const message = errorMessage(input.error)
  const code = errorCode(input.error, message)

  if (RECOVERABLE_CODES.has(code)) {
    return { kind: 'complete', code, message: userFacingRecoverableMessage(code, message) }
  }

  if (hasVisibleAssistantWork(input.parts) && /^(?:AGENT_TOOL_|DOIY_TOOL_)/.test(code)) {
    return {
      kind: 'complete',
      code,
      message: `工具调用遇到问题：${message}`,
    }
  }

  return { kind: 'fail', code, message }
}
