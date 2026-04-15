import type { App } from 'electron'
import { AgentJobQueue } from './AgentJobQueue'
import { AgentOrchestrator } from './AgentOrchestrator'
import { AgentQueryEngine } from './AgentQueryEngine'
import { initAgentRunLogger } from './AgentRunLogger'
import { AgentScheduler } from './AgentScheduler'

let orchestrator: AgentOrchestrator | null = null
let scheduler: AgentScheduler | null = null
let queryEngine: AgentQueryEngine | null = null

export function initAgentServices(app: App): void {
  if (orchestrator && scheduler) return

  initAgentRunLogger(app)
  const queue = new AgentJobQueue(2)
  queryEngine = new AgentQueryEngine(app)
  orchestrator = new AgentOrchestrator(queue, queryEngine)
  orchestrator.recoverPersistedJobs()
  scheduler = new AgentScheduler(orchestrator)
  scheduler.start()
}

export function getAgentOrchestrator(): AgentOrchestrator {
  if (!orchestrator) throw new Error('Agent services not initialized')
  return orchestrator
}

export function getAgentScheduler(): AgentScheduler {
  if (!scheduler) throw new Error('Agent services not initialized')
  return scheduler
}

export function getAgentQueryEngine(): AgentQueryEngine {
  if (!queryEngine) throw new Error('Agent services not initialized')
  return queryEngine
}

export function stopAgentServices(): void {
  if (scheduler) {
    scheduler.stop()
    scheduler = null
  }
  orchestrator = null
  queryEngine = null
}
