import type { ChatMessagePart, ChatPipelineMode, StartChatStreamInput } from '@/shared/ipc'
import { truncateText } from '@/shared/textPreview'
import type { DoiyActivatedSkillContext } from '../agent/types'
import { DEFAULT_CHAT_SESSION_TITLE } from './ChatSessionService'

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

export function createPipelinePart(mode: ChatPipelineMode, wikiWriteback: boolean): ChatMessagePart {
  return { type: 'pipeline', mode, wikiWriteback }
}

export function createUserMessageParts(input: StartChatStreamInput, message: string, mode: ChatPipelineMode, wikiWriteback: boolean): ChatMessagePart[] {
  const parts: ChatMessagePart[] = [createPipelinePart(mode, wikiWriteback), { type: 'text', partId: 'text-1', text: message }]
  if (input.inputDocument) {
    parts.push({ type: 'input_document', document: input.inputDocument })
  }
  return parts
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

export function deriveSessionTitleFromQuestion(question: string): string {
  const normalized = question
    .replace(/\s+/g, ' ')
    .replace(/^["'“”‘’「」『』]+|["'“”‘’「」『』。.!?！？:：,，;；]+$/g, '')
    .trim()

  if (!normalized) return DEFAULT_CHAT_SESSION_TITLE
  return normalized.length > 18 ? `${normalized.slice(0, 18)}…` : normalized
}
