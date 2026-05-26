import { Agent } from '@earendil-works/pi-agent-core'
import type { AgentMessage } from '@earendil-works/pi-agent-core'
import type { AssistantMessage as PiAssistantMessage, Message, UserMessage as PiUserMessage } from '@earendil-works/pi-ai'
import type { App } from 'electron'
import { resolveModelConfig } from '../agent/PiModelResolver'
import { getLogger } from '../logging/LoggerService'
import type { RetrievalChunk } from './types'

const logger = getLogger('retrieval.rerank')
const RERANK_TIMEOUT_MS = 8000

type RerankOutput = {
  orderedChunkIds: string[]
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timeout = setTimeout(() => {
      reject(new Error(`RERANK_TIMEOUT:${timeoutMs}`))
    }, timeoutMs)

    promise
      .then((result) => {
        clearTimeout(timeout)
        resolve(result)
      })
      .catch((error) => {
        clearTimeout(timeout)
        reject(error)
      })
  })
}

function extractJsonObject(raw: string): string | null {
  const first = raw.indexOf('{')
  const last = raw.lastIndexOf('}')
  if (first < 0 || last <= first) return null
  return raw.slice(first, last + 1)
}

function parseRerankOutput(raw: string): RerankOutput {
  const json = extractJsonObject(raw)
  if (!json) {
    throw new Error('RERANK_PARSE_FAILED: missing JSON object')
  }

  const parsed = JSON.parse(json) as { orderedChunkIds?: unknown }
  if (!Array.isArray(parsed.orderedChunkIds)) {
    throw new Error('RERANK_PARSE_FAILED: orderedChunkIds missing')
  }

  return {
    orderedChunkIds: parsed.orderedChunkIds.filter((item): item is string => typeof item === 'string' && item.length > 0),
  }
}

function buildRerankPrompt(question: string, candidates: RetrievalChunk[]): string {
  const lines = candidates.map((chunk, index) => {
    const location = chunk.page
      ? `page=${chunk.page}`
      : chunk.sectionTitle
        ? `section=${chunk.sectionTitle}`
        : `paragraph=${chunk.paragraph ?? 'n/a'}`

    return [
      `Candidate #${index + 1}`,
      `chunkId: ${chunk.id}`,
      `document: ${chunk.documentName}`,
      `location: ${location}`,
      `content: ${chunk.content}`,
    ].join('\n')
  }).join('\n\n---\n\n')

  return [
    `Question:\n${question}`,
    'Candidates:',
    lines,
    '',
    'Return JSON only: {"orderedChunkIds": ["chunk-id-1", "chunk-id-2", ...]}',
    'Rules:',
    '- Keep only the most relevant candidates.',
    '- Do not include ids outside the provided candidate list.',
    '- Preserve descending relevance order.',
  ].join('\n')
}

export class RerankService {
  constructor(private readonly app: App) {}

  async rerank(question: string, candidates: RetrievalChunk[]): Promise<{ orderedChunkIds: string[]; modelId: string; latencyMs: number }> {
    const startedAt = Date.now()
    const { model, apiKey } = resolveModelConfig(this.app)

    logger.info({
      model: model.id,
      candidateCount: candidates.length,
    }, 'rerank started')

    const systemPrompt = [
      'You are a retrieval reranker.',
      'Output must be strict JSON only.',
      'Never include explanations or markdown.',
    ].join(' ')

    const userPrompt = buildRerankPrompt(question, candidates)

    const messages: Message[] = [
      { role: 'user', content: userPrompt, timestamp: Date.now() } satisfies PiUserMessage,
    ]

    const agent = new Agent({
      initialState: {
        systemPrompt,
        model,
        tools: [],
        messages,
      },
      convertToLlm: (agentMessages: AgentMessage[]): Message[] => {
        return agentMessages.filter((message): message is Message =>
          typeof message === 'object'
          && message !== null
          && 'role' in message
          && (message.role === 'user' || message.role === 'assistant' || message.role === 'toolResult'),
        )
      },
      getApiKey: async () => apiKey,
      toolExecution: 'parallel',
    })

    let responseText = ''
    agent.subscribe((event) => {
      if (event.type !== 'message_update') return
      if (event.assistantMessageEvent.type !== 'text_delta') return
      responseText += event.assistantMessageEvent.delta
    })

    await withTimeout((async () => {
      await agent.continue()
      await agent.waitForIdle()
    })(), RERANK_TIMEOUT_MS)

    const parsed = parseRerankOutput(responseText)
    const duration = Date.now() - startedAt

    logger.info({
      model: model.id,
      candidateCount: candidates.length,
      selectedCount: parsed.orderedChunkIds.length,
      durationMs: duration,
    }, 'rerank completed')

    return {
      orderedChunkIds: parsed.orderedChunkIds,
      modelId: model.id,
      latencyMs: duration,
    }
  }
}
