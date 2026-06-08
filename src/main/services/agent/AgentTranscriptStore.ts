import type { AgentEvent, AgentMessage } from '@earendil-works/pi-agent-core'

export interface AgentTranscriptStore {
  appendEvent?(input: {
    event: AgentEvent
    runId: string
  }): Promise<void> | void
  saveMessages?(input: {
    messages: AgentMessage[]
    runId: string
  }): Promise<void> | void
}

export class NoopAgentTranscriptStore implements AgentTranscriptStore {}
