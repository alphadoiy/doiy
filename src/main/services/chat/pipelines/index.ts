import type { AgentQueryEngine } from '../../agent/AgentQueryEngine'
import { DefaultPipeline } from './DefaultPipeline'
import { KnowledgePipeline } from './KnowledgePipeline'
import { registerPipeline } from './PipelineRegistry'

export function initPipelines(queryEngine: AgentQueryEngine): void {
  registerPipeline('default', new DefaultPipeline(queryEngine))
  registerPipeline('knowledge', new KnowledgePipeline(queryEngine))
}

export { resolvePipeline } from './PipelineRegistry'
export { registerPipeline } from './PipelineRegistry'
export type { ChatPipeline, PipelineContext, PipelineResult, ChatModelMessage, AgentQueryStreamEvent } from './types'
