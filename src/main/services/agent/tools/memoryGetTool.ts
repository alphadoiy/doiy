import { Type } from '@mariozechner/pi-ai'
import type { AgentTool, AgentToolResult } from '@mariozechner/pi-agent-core'
import { getMemoryService, type MemoryItem } from '../../memory'

type MemoryGetDetails =
  | { found: false; id: string }
  | { found: true; item: MemoryItem }

export function createMemoryGetTool(): AgentTool {
  return {
    name: 'memory_get',
    label: '读取记忆',
    description: 'Read a persistent memory item by id after memory_search returns it.',
    parameters: Type.Object({
      id: Type.String({ description: 'Memory item id.' }),
    }),
    execute: async (_toolCallId, rawParams): Promise<AgentToolResult<MemoryGetDetails>> => {
      const params = rawParams as { id: string }
      const id = String(params.id ?? '').trim()
      if (!id) throw new Error('id 参数不能为空。')

      const item = getMemoryService().get(id)
      if (!item) {
        const details = { found: false as const, id }
        return { content: [{ type: 'text', text: `Memory item not found: ${id}` }], details }
      }

      const details = { found: true as const, item }
      return { content: [{ type: 'text', text: JSON.stringify(details) }], details }
    },
  }
}
