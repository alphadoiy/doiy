import { Type } from '@mariozechner/pi-ai'
import type { AgentTool, AgentToolResult } from '@mariozechner/pi-agent-core'
import { getMemoryService, type MemoryItem, type MemoryLayer } from '../../memory'

type MemoryWriteDetails = {
  item: MemoryItem
}

function normalizeLayer(value: unknown): MemoryLayer {
  return value === 'profile' || value === 'project' || value === 'session' || value === 'daily'
    ? value
    : 'project'
}

export function createMemoryWriteTool(): AgentTool {
  return {
    name: 'memory_write',
    label: '写入记忆',
    description: 'Create a durable memory item. Only store stable user preferences, project decisions, or facts worth reusing later.',
    parameters: Type.Object({
      layer: Type.Optional(Type.String({ description: 'Memory layer: profile, project, session, or daily. Default project.' })),
      title: Type.String({ description: 'Short memory title.' }),
      body: Type.String({ description: 'Durable memory content. Keep it specific and auditable.' }),
      tags: Type.Optional(Type.Array(Type.String({ description: 'Short tag.' }))),
      confidence: Type.Optional(Type.Number({ minimum: 0, maximum: 1, description: 'Confidence from 0 to 1. Default 0.7.' })),
      sourceRunId: Type.Optional(Type.String({ description: 'Run id or conversation id that produced this memory.' })),
    }),
    execute: async (_toolCallId, rawParams): Promise<AgentToolResult<MemoryWriteDetails>> => {
      const params = rawParams as {
        layer?: string
        title: string
        body: string
        tags?: string[]
        confidence?: number
        sourceRunId?: string
      }

      const item = getMemoryService().create({
        layer: normalizeLayer(params.layer),
        title: String(params.title ?? ''),
        body: String(params.body ?? ''),
        tags: params.tags,
        confidence: params.confidence,
        source: 'agent',
        sourceRunId: params.sourceRunId,
        status: 'active',
      })
      return {
        content: [{ type: 'text', text: `记忆已保存：${item.title} (${item.id})` }],
        details: { item },
      }
    },
  }
}
