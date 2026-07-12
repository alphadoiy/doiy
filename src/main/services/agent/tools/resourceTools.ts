import { Type } from '@earendil-works/pi-ai'
import type { AgentTool, AgentToolResult } from '@earendil-works/pi-agent-core'
import { downloadResource, inspectZipArchive } from '../../resources/ResourceService'

export function createResourceDownloadTool(): AgentTool {
  return {
    name: 'resource_download',
    label: '下载资源',
    description: 'Download an HTTP/HTTPS resource into the workspace .doiy/downloads folder. Use for zip packages or other files the user asks to install/import.',
    parameters: Type.Object({
      url: Type.String({ description: 'HTTP or HTTPS URL to download.' }),
      filename: Type.Optional(Type.String({ description: 'Optional target filename.' })),
    }),
    execute: async (_toolCallId, rawParams): Promise<AgentToolResult<any>> => {
      const params = rawParams as { url?: string; filename?: string }
      if (!params.url?.trim()) throw new Error('url is required.')
      const result = await downloadResource({
        url: params.url,
        filename: params.filename,
      })
      return { content: [{ type: 'text', text: JSON.stringify(result) }], details: result }
    },
  }
}

export function createArchiveInspectTool(roots: string[]): AgentTool {
  return {
    name: 'archive_inspect',
    label: '解析归档',
    description: 'Inspect a local zip archive inside the workspace and list entries, including detected SKILL.md candidates.',
    parameters: Type.Object({
      path: Type.String({ description: 'Local zip file path inside the workspace.' }),
    }),
    execute: async (_toolCallId, rawParams): Promise<AgentToolResult<any>> => {
      const params = rawParams as { path?: string }
      if (!params.path?.trim()) throw new Error('path is required.')
      const result = await inspectZipArchive(params.path, roots)
      return { content: [{ type: 'text', text: JSON.stringify(result) }], details: result }
    },
  }
}
