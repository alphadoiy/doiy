import type { AgentQueryEngine } from '../../agent/AgentQueryEngine'
import { buildPipelineModelMessages } from './buildModelMessages'
import type { ChatPipeline, PipelineContext, PipelineResult } from './types'

export class KnowledgePipeline implements ChatPipeline {
  constructor(private readonly queryEngine: AgentQueryEngine) {}

  async execute(ctx: PipelineContext): Promise<PipelineResult> {
    const modelMessages = buildPipelineModelMessages(ctx.contextMessages)

    const result = await this.queryEngine.execute(
      { question: ctx.question, mode: 'global' },
      ctx.runId,
      {
        abortSignal: ctx.abortSignal,
        allowedWriteTools: ctx.allowedWriteTools,
        skipKnowledgeRetrieval: false,
        modelId: ctx.modelId,
        thinkingEnabled: ctx.thinkingEnabled,
        systemPromptAppend: ctx.systemPromptAppend,
        onApprovalRequired: ctx.onApprovalRequired,
        modelMessages,
        onEvent: ctx.onEvent,
        onRuntimeEvent: ctx.onRuntimeEvent,
        approvalResume: ctx.approvalResume,
        initialActivatedSkills: ctx.initialActivatedSkills,
      },
    )

    return result
  }
}
