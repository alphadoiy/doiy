import type { ChatMessagePart, ChatMessageToolPart, ToolCallDisplay } from '@/shared/ipc'

export function isIncompleteToolPart(part: ChatMessagePart): part is ChatMessageToolPart {
  return part.type === 'tool' && part.status === 'running'
}

export function failIncompleteToolParts(
  parts: ChatMessagePart[],
  message: string,
  buildDisplay: (part: ChatMessageToolPart) => ToolCallDisplay,
): ChatMessagePart[] {
  return parts.map((part) => {
    if (!isIncompleteToolPart(part)) return part
    const nextPart: ChatMessageToolPart = {
      ...part,
      status: 'error',
      output: message,
    }
    nextPart.display = buildDisplay(nextPart)
    return nextPart
  })
}
