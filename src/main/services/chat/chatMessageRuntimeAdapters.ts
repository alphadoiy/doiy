import type { AssistantMessage as PiAssistantMessage, Message, UserMessage as PiUserMessage } from '@earendil-works/pi-ai'
import type { ChatMessage, ChatMessagePart, ChatPipelineMode, StartChatStreamInput } from '@/shared/ipc'
import { stringifyPreview, truncateText } from '@/shared/textPreview'
import type { resolveModelConfig } from '../agent/PiModelResolver'
import type { DoiyActivatedSkillContext } from '../agent/types'
import { DEFAULT_CHAT_SESSION_TITLE } from './ChatSessionService'
import type { ChatModelMessage } from './pipelines'

const MAX_LOG_MESSAGE_CHARS = 4000

export function selectedSkillsToActivated(skills?: Array<{ slug: string; name: string; description?: string }>): DoiyActivatedSkillContext[] {
  const now = Date.now()
  return (skills ?? [])
    .filter((skill) => skill.slug.trim() && skill.name.trim())
    .map((skill) => ({
      slug: skill.slug.trim(),
      name: skill.name.trim(),
      description: skill.description?.trim() || undefined,
      activatedAt: now,
    }))
}

export function hasTextPart(parts: ChatMessagePart[]): boolean {
  return parts.some((part) => (part.type === 'text' || part.type === 'thinking') && part.text.trim())
}

export function toModelMessage(message: ChatMessage): ChatModelMessage | null {
  if (message.status !== 'done') {
    return null
  }

  if (message.role !== 'system' && message.role !== 'user' && message.role !== 'assistant') {
    return null
  }

  const content = message.parts
    .map((part) => (part.type === 'text' ? part.text : ''))
    .join('')

  if (!content.trim()) {
    return null
  }

  return {
    role: message.role,
    content,
  }
}

export function createPipelinePart(mode: ChatPipelineMode, wikiWriteback: boolean): ChatMessagePart {
  return { type: 'pipeline', mode, wikiWriteback }
}

export function createUserMessageParts(input: StartChatStreamInput, message: string, mode: ChatPipelineMode, wikiWriteback: boolean): ChatMessagePart[] {
  const parts: ChatMessagePart[] = [createPipelinePart(mode, wikiWriteback), { type: 'text', text: message }]
  if (input.inputDocument) {
    parts.push({ type: 'input_document', document: input.inputDocument })
  }
  return parts
}

export function toLoggableModelMessages(messages: ChatModelMessage[]): Array<{ role: ChatModelMessage['role']; content: string }> {
  return messages.map((message) => {
    const raw = typeof message.content === 'string' ? message.content : stringifyPreview(message.content, MAX_LOG_MESSAGE_CHARS)
    const content = truncateText(raw, MAX_LOG_MESSAGE_CHARS)
    return {
      role: message.role,
      content,
    }
  })
}

export function summarizePartsForLog(parts: ChatMessagePart[]): Array<Record<string, unknown>> {
  return parts.map((part) => {
    if (part.type === 'text' || part.type === 'thinking') {
      return {
        type: part.type,
        length: part.text.length,
        preview: truncateText(part.text, 300),
      }
    }
    if (part.type === 'tool') {
      return {
        type: part.type,
        toolCallId: part.toolCallId,
        toolName: part.toolName,
        status: part.status,
        hasInput: Boolean(part.input),
        hasOutput: Boolean(part.output),
        approvalStatus: part.approval?.status,
      }
    }
    if (part.type === 'pipeline') {
      return {
        type: part.type,
        mode: part.mode,
        wikiWriteback: part.wikiWriteback,
      }
    }
    if (part.type === 'citation') {
      return {
        type: part.type,
        documentId: part.documentId,
        documentName: part.documentName,
        page: part.page,
        paragraph: part.paragraph,
      }
    }
    if (part.type === 'artifact') {
      return {
        type: part.type,
        artifactId: part.artifact.id,
        title: part.artifact.title,
        path: part.artifact.path,
      }
    }
    if (part.type === 'input_document') {
      return {
        type: part.type,
        nodeCount: part.document.nodes.length,
      }
    }
    return { type: part.type }
  })
}

export function pickLatestUserQuestion(messages: ChatModelMessage[]): string {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const message = messages[i]
    if (message.role !== 'user') continue
    if (typeof message.content === 'string' && message.content.trim()) {
      return message.content.trim()
    }
    return JSON.stringify(message.content)
  }
  return ''
}

export function toPiSeedMessages(messages: ChatModelMessage[], model: ReturnType<typeof resolveModelConfig>['model']): Message[] {
  const seeded: Message[] = []
  let syntheticTimestamp = Date.now()
  for (const message of messages) {
    if (!message.content.trim()) continue
    if (message.role === 'system') continue
    if (message.role === 'user') {
      seeded.push({ role: 'user', content: message.content, timestamp: syntheticTimestamp++ } satisfies PiUserMessage)
      continue
    }
    seeded.push({
      role: 'assistant',
      content: [{ type: 'text', text: message.content }],
      api: model.api,
      provider: model.provider,
      model: model.id,
      usage: {
        input: 0,
        output: 0,
        cacheRead: 0,
        cacheWrite: 0,
        totalTokens: 0,
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
      },
      stopReason: 'stop',
      timestamp: syntheticTimestamp++,
    } satisfies PiAssistantMessage)
  }
  return seeded
}

export function isFirstConversationTurn(messages: ChatModelMessage[]): boolean {
  return messages.filter((message) => message.role === 'user' || message.role === 'assistant').length === 1
}

export function deriveSessionTitleFromQuestion(question: string): string {
  const normalized = question
    .replace(/\s+/g, ' ')
    .replace(/^["'“”‘’「」『』]+|["'“”‘’「」『』。.!?！？:：,，;；]+$/g, '')
    .trim()

  if (!normalized) return DEFAULT_CHAT_SESSION_TITLE
  return normalized.length > 18 ? `${normalized.slice(0, 18)}…` : normalized
}
