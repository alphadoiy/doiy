import type { AgentQueryEngine } from '../../agent/AgentQueryEngine'
import { buildPipelineModelMessages } from './buildModelMessages'
import type { ChatPipeline, PipelineContext, PipelineResult } from './types'

export class DefaultPipeline implements ChatPipeline {
  constructor(private readonly queryEngine: AgentQueryEngine) {}

  async execute(ctx: PipelineContext): Promise<PipelineResult> {
    const modelMessages = buildPipelineModelMessages(ctx.contextMessages)

    const result = await this.queryEngine.execute(
      { question: ctx.question, mode: 'global', selectedSkillIds: ctx.selectedSkillIds },
      ctx.runId,
      {
        abortSignal: ctx.abortSignal,
        skipKnowledgeRetrieval: true,
        modelId: ctx.modelId,
        enableWriteTools: Boolean(ctx.onApprovalRequired),
        onApprovalRequired: ctx.onApprovalRequired,
        modelMessages,
        onEvent: ctx.onEvent,
      },
    )

    return result
  }
}
