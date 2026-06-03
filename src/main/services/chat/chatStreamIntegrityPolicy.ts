import type { ChatMessagePart, ChatMessageToolPart, ToolCallDisplay } from '@/shared/ipc'

export function lastNonEmptyMessagePart(parts: ChatMessagePart[]): ChatMessagePart | undefined {
  for (let index = parts.length - 1; index >= 0; index -= 1) {
    const part = parts[index]
    if (!part) continue
    if ((part.type === 'text' || part.type === 'thinking') && !part.text.trim()) continue
    return part
  }
  return undefined
}

function isTransientBoundaryDelta(delta: string): boolean {
  const trimmed = delta.trim()
  if (!trimmed) return false
  if (/^[。.!?,，、:：;；]$/.test(trimmed)) return true
  return trimmed.length <= 16 && /^<\/?[A-Za-z0-9:-]*$/.test(trimmed)
}

export function shouldSuppressBoundaryTextDelta(
  parts: ChatMessagePart[],
  delta: string,
  partType: 'text' | 'thinking',
): boolean {
  if (partType !== 'text' || !isTransientBoundaryDelta(delta)) return false
  const last = lastNonEmptyMessagePart(parts)
  return last?.type === 'tool' || last?.type === 'artifact'
}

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
