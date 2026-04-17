import type { AgentQueryEngine } from '../../agent/AgentQueryEngine'
import { buildPipelineModelMessages } from './buildModelMessages'
import type { ChatPipeline, PipelineContext, PipelineResult } from './types'

export class DefaultPipeline implements ChatPipeline {
  constructor(private readonly queryEngine: AgentQueryEngine) {}

  async execute(ctx: PipelineContext): Promise<PipelineResult> {
    const modelMessages = buildPipelineModelMessages(ctx.contextMessages)

    const result = await this.queryEngine.execute(
      { question: ctx.question, mode: 'global' },
      ctx.runId,
      {
        abortSignal: ctx.abortSignal,
        skipKnowledgeRetrieval: true,
        modelId: ctx.modelId,
        systemPrompt: '你是 Doiy 助手，可以调用只读工具帮助回答，中文输出并保持简洁。',
        modelMessages,
        onEvent: ctx.onEvent,
      },
    )

    return result
  }
}
