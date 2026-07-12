import type { WikiQueryService } from '../../wiki'
import { buildPipelineModelMessages } from './buildModelMessages'
import type { ChatPipeline, PipelineContext, PipelineResult } from './types'

export class WikiPipeline implements ChatPipeline {
  constructor(private readonly wikiQueryService: WikiQueryService) {}

  async execute(ctx: PipelineContext): Promise<PipelineResult> {
    const modelMessages = buildPipelineModelMessages(ctx.contextMessages)
    return this.wikiQueryService.answer({
      question: ctx.question,
      runId: ctx.runId,
      modelId: ctx.modelId,
      modelMessages,
      systemPromptAppend: ctx.systemPromptAppend,
      thinkingEnabled: ctx.thinkingEnabled,
      writebackEnabled: ctx.wikiWriteback,
      abortSignal: ctx.abortSignal,
      onEvent: ctx.onEvent ?? (() => {}),
    })
  }
}
