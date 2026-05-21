import type { App } from 'electron'
import { AgentJobQueue } from './AgentJobQueue'
import { AgentOrchestrator } from './AgentOrchestrator'
import { AgentQueryEngine } from './AgentQueryEngine'
import { initAgentRunLogger } from './AgentRunLogger'
import { AgentScheduler } from './AgentScheduler'
import { setAgentJobStarter } from './AgentJobStarter'
import { getHybridSearchService, getIngestPipelineService, initRetrievalServices, recoverPendingIndexes } from '../retrieval'

export {
  DoiyAgentRuntime,
  DoiyGeneralAgentBrain,
  createDoiyLlmExecutor,
  createDoiyQueryRuntime,
  createDoiyToolExecutors,
} from './runtime'
export type {
  DoiyAgentBrain,
  DoiyAgentContext,
  DoiyAgentEvent,
  DoiyAgentInstruction,
  DoiyAgentState,
  DoiyInstructionExecutor,
  DoiyPlan,
  DoiyPlanStep,
  DoiyToolCall,
  DoiyToolResult,
} from './runtime'

let orchestrator: AgentOrchestrator | null = null
let scheduler: AgentScheduler | null = null
let queryEngine: AgentQueryEngine | null = null

export function initAgentServices(app: App): void {
  if (orchestrator && scheduler) return

  initAgentRunLogger(app)
  initRetrievalServices(app)
  const queue = new AgentJobQueue(2)
  queryEngine = new AgentQueryEngine(app, getHybridSearchService())
  orchestrator = new AgentOrchestrator(app, queue, queryEngine, getIngestPipelineService())
  setAgentJobStarter(orchestrator)
  orchestrator.recoverPersistedJobs()
  scheduler = new AgentScheduler(orchestrator)
  scheduler.start()
  void recoverPendingIndexes()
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
  setAgentJobStarter(null)
  orchestrator = null
  queryEngine = null
}
