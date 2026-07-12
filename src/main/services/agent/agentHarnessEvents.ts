import type { AgentEvent } from '@earendil-works/pi-agent-core'

const AGENT_EVENT_TYPES = new Set([
  'agent_start',
  'agent_end',
  'turn_start',
  'turn_end',
  'message_start',
  'message_update',
  'message_end',
  'tool_execution_start',
  'tool_execution_update',
  'tool_execution_end',
])

export function isAgentEvent(event: unknown): event is AgentEvent {
  return Boolean(
    event
      && typeof event === 'object'
      && 'type' in event
      && typeof event.type === 'string'
      && AGENT_EVENT_TYPES.has(event.type),
  )
}
