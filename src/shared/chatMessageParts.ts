import type {
  ArtifactRef,
  ChatMessagePart,
  ChatMessageToolPart,
} from './ipc'
import { removeToolResultThinkingPlaceholders, TOOL_RESULT_THINKING_PLACEHOLDER } from './chatThinking'

export type AssistantTextPartType = 'text' | 'thinking'
export type AssistantTextPart = Extract<ChatMessagePart, { type: AssistantTextPartType }>

export function isAssistantTextPart(part: ChatMessagePart): part is AssistantTextPart {
  return part.type === 'text' || part.type === 'thinking'
}

function stripEmptyAssistantTextPlaceholders(parts: ChatMessagePart[]): ChatMessagePart[] {
  return parts.filter((part) => !isAssistantTextPart(part) || part.text.length > 0)
}

export function appendAssistantTextDelta(
  parts: ChatMessagePart[],
  delta: string,
  partType: AssistantTextPartType = 'text',
): ChatMessagePart[] {
  if (!delta) return parts

  const textCanReplaceToolPlaceholder =
    partType === 'text'
    || (partType === 'thinking' && delta !== TOOL_RESULT_THINKING_PLACEHOLDER)

  const next = stripEmptyAssistantTextPlaceholders(
    textCanReplaceToolPlaceholder ? removeToolResultThinkingPlaceholders(parts) : [...parts],
  )
  const last = next[next.length - 1]

  if (last?.type === partType) {
    next[next.length - 1] = {
      ...last,
      text: `${last.text}${delta}`,
    } as ChatMessagePart
    return next
  }

  next.push({ type: partType, text: delta } as ChatMessagePart)
  return next
}

export function upsertChatToolPart(
  parts: ChatMessagePart[],
  nextPart: ChatMessageToolPart,
): ChatMessagePart[] {
  const next = [...parts]
  const targetIndex = next.findIndex(
    (part): part is ChatMessageToolPart =>
      part.type === 'tool' && part.toolCallId === nextPart.toolCallId,
  )
  if (targetIndex >= 0) {
    const existing = next[targetIndex] as ChatMessageToolPart
    next[targetIndex] = {
      ...existing,
      ...nextPart,
      input: nextPart.input ?? existing.input,
      output: nextPart.output ?? existing.output,
      approval: nextPart.approval ?? existing.approval,
      display: nextPart.display ?? existing.display,
    }
    return next
  }
  next.push(nextPart)
  return next
}

export function appendArtifactParts(parts: ChatMessagePart[], artifacts: ArtifactRef[]): ChatMessagePart[] {
  if (artifacts.length === 0) return parts
  const existingPaths = new Set(
    parts
      .filter((part): part is Extract<ChatMessagePart, { type: 'artifact' }> => part.type === 'artifact')
      .map((part) => part.artifact.path),
  )
  const next = [...parts]
  for (const artifact of artifacts) {
    if (existingPaths.has(artifact.path)) continue
    existingPaths.add(artifact.path)
    next.push({ type: 'artifact', artifact })
  }
  return next.length === parts.length ? parts : next
}

export function replaceCitationParts(
  parts: ChatMessagePart[],
  citations: Extract<ChatMessagePart, { type: 'citation' }>[],
): ChatMessagePart[] {
  return [
    ...parts.filter((part) => part.type !== 'citation'),
    ...citations,
  ]
}
