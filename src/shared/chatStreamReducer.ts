import type {
  ArtifactRef,
  ChatMessage,
  ChatMessagePart,
  ChatMessageStatus,
  ChatStreamMutation,
  ChatMessageToolPart,
} from './ipc'
import { removeToolResultThinkingPlaceholders } from './chatThinking'
import {
  appendArtifactParts,
  appendAssistantTextDelta,
  isAssistantTextPart,
  replaceCitationParts,
  resolveAssistantTextDeltaTarget,
  upsertChatToolPart,
  type AssistantTextDelta,
} from './chatMessageParts'

type CitationPart = Extract<ChatMessagePart, { type: 'citation' }>
export type AssistantTextDeltaMutation = AssistantTextDelta & { partId: string }

export type ChatStreamPartsMutation =
  | { type: 'assistant-text-delta'; delta: AssistantTextDeltaMutation }
  | { type: 'assistant-content-snapshot'; contentParts: ChatMessagePart[] }
  | { type: 'tool-upsert'; toolPart: ChatMessageToolPart }
  | { type: 'artifacts-append'; artifacts: ArtifactRef[] }
  | { type: 'citations-replace'; citations: CitationPart[] }
  | { type: 'strip-transient-parts' }

export type ChatStreamPartsReduction = {
  parts: ChatMessagePart[]
  changed: boolean
  targetPartId?: string
}

export type ChatStreamMessageReduction = {
  message: ChatMessage
  parts: ChatMessagePart[]
  changed: boolean
  targetPartId?: string
}

// The reducer is the single structural mutation layer for assistant stream parts.
// Renderers consume targetPartId from mutations; they should not invent part order or identity.
function assertNeverMutation(mutation: never): never {
  throw new Error(`CHAT_STREAM_INVARIANT: Unsupported stream mutation ${(mutation as { type?: unknown }).type}`)
}

export function chatStreamMutationToPartsMutation(mutation: ChatStreamMutation): ChatStreamPartsMutation {
  switch (mutation.type) {
    case 'assistant-text-delta':
      return {
        type: 'assistant-text-delta',
        delta: mutation,
      }
    case 'assistant-content-snapshot':
      return {
        type: 'assistant-content-snapshot',
        contentParts: mutation.contentParts,
      }
    case 'tool-upsert':
      return {
        type: 'tool-upsert',
        toolPart: mutation.toolPart,
      }
    case 'artifacts-append':
      return {
        type: 'artifacts-append',
        artifacts: mutation.artifacts,
      }
    case 'citations-replace':
      return {
        type: 'citations-replace',
        citations: mutation.citations,
      }
    default:
      return assertNeverMutation(mutation)
  }
}

function hasNonEmptyAssistantText(parts: ChatMessagePart[], type: 'text' | 'thinking'): boolean {
  return parts.some((part) => part.type === type && part.text.trim().length > 0)
}

function validateAssistantTextPartIds(parts: ChatMessagePart[]): void {
  const usedPartIds = new Set<string>()

  for (const part of parts) {
    if (!isAssistantTextPart(part)) continue

    if (!part.partId) {
      throw new Error(`CHAT_STREAM_INVARIANT: Assistant ${part.type} part is missing partId.`)
    }
    if (usedPartIds.has(part.partId)) {
      throw new Error(`CHAT_STREAM_INVARIANT: Duplicate assistant text partId ${part.partId}.`)
    }
    usedPartIds.add(part.partId)
  }
}

function stripEmptyAssistantTextPlaceholders(parts: ChatMessagePart[]): ChatMessagePart[] {
  let next: ChatMessagePart[] | null = null

  parts.forEach((part, index) => {
    if (isAssistantTextPart(part) && part.text.length === 0) {
      next = next ?? parts.slice(0, index)
      return
    }
    next?.push(part)
  })

  return next ?? parts
}

function mergeAssistantContentSnapshot(
  existingParts: ChatMessagePart[],
  contentParts: ChatMessagePart[],
): ChatMessagePart[] {
  if (contentParts.length === 0) return existingParts

  const baseParts = stripEmptyAssistantTextPlaceholders(existingParts)

  const hasStreamedText = hasNonEmptyAssistantText(baseParts, 'text')
  if (hasStreamedText) return baseParts

  const hasStreamedThinking = hasNonEmptyAssistantText(baseParts, 'thinking')
  let next = baseParts

  for (const part of contentParts) {
    if (!isAssistantTextPart(part) || !part.text) continue
    if (part.type === 'thinking' && hasStreamedThinking) continue
    const last = next[next.length - 1]
    if (last?.type === part.type && last.partId === part.partId) {
      next = [
        ...next.slice(0, -1),
        {
          ...last,
          text: `${last.text}${part.text}`,
        },
      ]
      continue
    }
    next = [...next, part]
  }

  return next
}

function stripTransientParts(parts: ChatMessagePart[]): ChatMessagePart[] {
  const next = removeToolResultThinkingPlaceholders(parts)
  return next.length === parts.length ? parts : next
}

export function createAssistantTextDeltaMutation(
  parts: ChatMessagePart[],
  delta: AssistantTextDelta,
): AssistantTextDeltaMutation {
  const target = resolveAssistantTextDeltaTarget(parts, delta.delta, delta.partType)

  return {
    ...delta,
    partId: target.partId,
  }
}

export function reduceChatMessageParts(
  parts: ChatMessagePart[],
  mutation: ChatStreamPartsMutation,
): ChatStreamPartsReduction {
  switch (mutation.type) {
    case 'assistant-text-delta': {
      const { delta, partId, partType } = mutation.delta
      if (!delta) return { parts, changed: false }
      const target = resolveAssistantTextDeltaTarget(parts, delta, partType)
      if (target.partId !== partId) {
        throw new Error(`CHAT_STREAM_INVARIANT: Assistant text delta expected ${target.partId}, received ${partId}.`)
      }
      const appendedParts = appendAssistantTextDelta(parts, delta, partType, partId)
      validateAssistantTextPartIds(appendedParts)
      const targetPartIndex = target.partIndex
      const targetPart = appendedParts[targetPartIndex]
      if (!isAssistantTextPart(targetPart) || targetPart.partId !== partId) {
        throw new Error(`CHAT_STREAM_INVARIANT: Assistant text delta target ${partId} was not applied.`)
      }
      return {
        parts: appendedParts,
        changed: appendedParts !== parts,
        targetPartId: partId,
      }
    }

    case 'assistant-content-snapshot': {
      const nextParts = mergeAssistantContentSnapshot(parts, mutation.contentParts)
      validateAssistantTextPartIds(nextParts)
      return {
        parts: nextParts,
        changed: nextParts !== parts,
      }
    }

    case 'tool-upsert': {
      const nextParts = upsertChatToolPart(parts, mutation.toolPart)
      validateAssistantTextPartIds(nextParts)
      return {
        parts: nextParts,
        changed: nextParts !== parts,
      }
    }

    case 'artifacts-append': {
      const nextParts = appendArtifactParts(parts, mutation.artifacts)
      validateAssistantTextPartIds(nextParts)
      return {
        parts: nextParts,
        changed: nextParts !== parts,
      }
    }

    case 'citations-replace': {
      const nextParts = replaceCitationParts(parts, mutation.citations)
      validateAssistantTextPartIds(nextParts)
      return {
        parts: nextParts,
        changed: nextParts !== parts,
      }
    }

    case 'strip-transient-parts': {
      const nextParts = stripTransientParts(parts)
      validateAssistantTextPartIds(nextParts)
      return {
        parts: nextParts,
        changed: nextParts !== parts,
      }
    }
  }
}

export function reduceChatStreamMessage(
  message: ChatMessage,
  mutation: ChatStreamPartsMutation,
  options: {
    status?: ChatMessageStatus
    updatedAt?: number
  } = {},
): ChatStreamMessageReduction {
  const reduction = reduceChatMessageParts(message.parts, mutation)
  const statusChanged = options.status !== undefined && options.status !== message.status
  const updatedAtChanged = options.updatedAt !== undefined && options.updatedAt !== message.updatedAt

  if (!reduction.changed && !statusChanged && !updatedAtChanged) {
    return {
      message,
      parts: message.parts,
      changed: false,
      targetPartId: reduction.targetPartId,
    }
  }

  const nextMessage: ChatMessage = {
    ...message,
    parts: reduction.parts,
    status: options.status ?? message.status,
    updatedAt: options.updatedAt ?? message.updatedAt,
  }

  return {
    message: nextMessage,
    parts: reduction.parts,
    changed: true,
    targetPartId: reduction.targetPartId,
  }
}
