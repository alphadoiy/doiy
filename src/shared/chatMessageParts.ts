import type {
  ArtifactRef,
  ChatMessagePart,
  ChatMessageToolPart,
  PiAgentStreamEvent,
} from './ipc'
import { removeToolResultThinkingPlaceholders, TOOL_RESULT_THINKING_PLACEHOLDER } from './chatThinking'

export type AssistantTextPartType = 'text' | 'thinking'
export type AssistantTextPart = Extract<ChatMessagePart, { type: AssistantTextPartType }>
export type AssistantTextDelta = {
  partType: AssistantTextPartType
  delta: string
}

export type AssistantTextDeltaTarget = {
  partId: string
  partIndex: number
}

export function isAssistantTextPart(part: ChatMessagePart): part is AssistantTextPart {
  return part.type === 'text' || part.type === 'thinking'
}

function stripEmptyAssistantTextPlaceholders(parts: ChatMessagePart[]): ChatMessagePart[] {
  return parts.filter((part) => !isAssistantTextPart(part) || part.text.length > 0)
}

function prepareAssistantTextDeltaParts(
  parts: ChatMessagePart[],
  delta: string,
  partType: AssistantTextPartType = 'text',
): ChatMessagePart[] {
  const textCanReplaceToolPlaceholder =
    partType === 'text'
    || (partType === 'thinking' && delta !== TOOL_RESULT_THINKING_PLACEHOLDER)

  return stripEmptyAssistantTextPlaceholders(
    textCanReplaceToolPlaceholder ? removeToolResultThinkingPlaceholders(parts) : [...parts],
  )
}

function syncPartIdOrdinal(
  partId: string,
  nextOrdinal: Record<AssistantTextPartType, number>,
): void {
  const match = /^(text|thinking)-(\d+)$/.exec(partId)
  if (!match) return

  const type = match[1] as AssistantTextPartType
  const ordinal = Number.parseInt(match[2], 10)
  if (Number.isFinite(ordinal)) {
    nextOrdinal[type] = Math.max(nextOrdinal[type], ordinal + 1)
  }
}

function nextAssistantTextPartId(
  parts: ChatMessagePart[],
  partType: AssistantTextPartType,
): string {
  const usedPartIds = new Set<string>()
  const nextOrdinal: Record<AssistantTextPartType, number> = {
    thinking: 1,
    text: 1,
  }

  for (const part of parts) {
    if (!isAssistantTextPart(part)) continue
    usedPartIds.add(part.partId)
    syncPartIdOrdinal(part.partId, nextOrdinal)
  }

  let candidate: string
  do {
    candidate = `${partType}-${nextOrdinal[partType]}`
    nextOrdinal[partType] += 1
  } while (usedPartIds.has(candidate))

  return candidate
}

export function resolveAssistantTextDeltaTarget(
  parts: ChatMessagePart[],
  delta: string,
  partType: AssistantTextPartType = 'text',
): AssistantTextDeltaTarget {
  const next = prepareAssistantTextDeltaParts(parts, delta, partType)
  const last = next[next.length - 1]

  if (last?.type === partType) {
    return {
      partId: last.partId,
      partIndex: next.length - 1,
    }
  }

  return {
    partId: nextAssistantTextPartId(next, partType),
    partIndex: next.length,
  }
}

export function appendAssistantTextDelta(
  parts: ChatMessagePart[],
  delta: string,
  partType: AssistantTextPartType,
  partId: string,
): ChatMessagePart[] {
  if (!delta) return parts

  const next = prepareAssistantTextDeltaParts(parts, delta, partType)
  const last = next[next.length - 1]

  if (last?.type === partType) {
    if (last.partId !== partId) {
      throw new Error(`CHAT_STREAM_INVARIANT: Delta for ${partId} cannot append to ${last.partId}.`)
    }
    next[next.length - 1] = {
      ...last,
      text: `${last.text}${delta}`,
    }
    return next
  }

  next.push({ type: partType, partId, text: delta })
  return next
}

export function readPiTextStreamDelta(event: PiAgentStreamEvent): AssistantTextDelta | null {
  if (event.type !== 'message_update') return null

  const type = event.assistantMessageEvent.type
  if (type !== 'text_delta' && type !== 'thinking_delta') return null

  const delta = typeof event.assistantMessageEvent.delta === 'string' ? event.assistantMessageEvent.delta : ''
  if (!delta) return null

  return {
    delta,
    partType: type === 'thinking_delta' ? 'thinking' : 'text',
  }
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
