import type { ChatModelMessage } from './types'

export function buildPipelineModelMessages(
  messages: ChatModelMessage[],
): Array<{ role: 'system' | 'user' | 'assistant'; content: string }> {
  return messages
    .filter((m) => m.role === 'system' || m.role === 'user' || m.role === 'assistant')
    .map((m) => ({
      role: m.role,
      content: typeof m.content === 'string' ? m.content : JSON.stringify(m.content),
    }))
}
