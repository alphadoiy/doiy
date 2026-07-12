import type { ChatMessagePart } from './ipc'

export const TOOL_RESULT_THINKING_PLACEHOLDER = '正在基于工具结果继续思考…'

export function isToolResultThinkingPlaceholder(part: ChatMessagePart): boolean {
  return part.type === 'thinking' && part.text === TOOL_RESULT_THINKING_PLACEHOLDER
}

export function removeToolResultThinkingPlaceholders(parts: ChatMessagePart[]): ChatMessagePart[] {
  return parts.filter((part) => !isToolResultThinkingPlaceholder(part))
}
