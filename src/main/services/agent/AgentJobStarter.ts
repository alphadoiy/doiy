import type { AgentJob, StartAgentJobInput } from './types'

type StartJobResult = {
  job: AgentJob
  deduped: boolean
}

type AgentJobStarter = {
  startJob: (input: StartAgentJobInput) => AgentJob
  startJobWithMeta: (input: StartAgentJobInput) => StartJobResult
}

let starter: AgentJobStarter | null = null

export function setAgentJobStarter(nextStarter: AgentJobStarter | null): void {
  starter = nextStarter
}

export function startAgentJob(input: StartAgentJobInput): AgentJob {
  if (!starter) throw new Error('Agent job starter not initialized')
  return starter.startJob(input)
}

export function startAgentJobWithMeta(input: StartAgentJobInput): StartJobResult {
  if (!starter) throw new Error('Agent job starter not initialized')
  return starter.startJobWithMeta(input)
}
