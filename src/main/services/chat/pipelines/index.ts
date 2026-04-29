import type { App } from 'electron'
import type { AgentQueryEngine } from '../../agent/AgentQueryEngine'
import type { AgentOrchestrator } from '../../agent/AgentOrchestrator'
import { DefaultPipeline } from './DefaultPipeline'
import { KnowledgePipeline } from './KnowledgePipeline'
import { WikiPipeline } from './WikiPipeline'
import { WikiQueryService } from '../../wiki'
import { registerPipeline } from './PipelineRegistry'

export function initPipelines(app: App, queryEngine: AgentQueryEngine, orchestrator: AgentOrchestrator): void {
  registerPipeline('default', new DefaultPipeline(queryEngine))
  registerPipeline('knowledge', new KnowledgePipeline(queryEngine))
  registerPipeline('wiki', new WikiPipeline(new WikiQueryService(app, orchestrator)))
}

export { resolvePipeline } from './PipelineRegistry'
export { registerPipeline } from './PipelineRegistry'
export type { ChatPipeline, PipelineContext, PipelineResult, ChatModelMessage, AgentQueryStreamEvent } from './types'
