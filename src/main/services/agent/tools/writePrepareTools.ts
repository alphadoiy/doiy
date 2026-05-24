import { Type } from '@mariozechner/pi-ai'
import type { AgentTool, AgentToolResult } from '@mariozechner/pi-agent-core'
import { createWriteApproval } from './writeApprovalStore'

function result(payload: Record<string, unknown>): AgentToolResult<unknown> {
  return {
    content: [{ type: 'text', text: JSON.stringify(payload) }],
    details: payload,
  }
}

function textValue(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

export function createNoteWritePrepareTool(): AgentTool {
  return {
    name: 'note_write_prepare',
    label: '准备写入笔记',
    description: 'Request user approval before preparing note_write content. Provide only concise intent, target title, and content scope. Do not include the full note body.',
    parameters: Type.Object({
      action: Type.Union([
        Type.Literal('create'),
        Type.Literal('update'),
      ], { description: 'Whether the later note_write will create or update a note.' }),
      noteId: Type.Optional(Type.String({ description: 'Target note ID for updates. Omit for new notes.' })),
      title: Type.String({ description: 'Target note title. Required for creation; for updates pass the current title unless intentionally changing it.' }),
      intent: Type.String({ description: 'Concise explanation of what will be written and why.' }),
      contentScope: Type.Optional(Type.String({ description: 'Short summary of the content scope.' })),
    }),
    execute: async (_toolCallId, rawParams): Promise<AgentToolResult<unknown>> => {
      const params = rawParams as Record<string, unknown>
      const action = textValue(params.action)
      const noteId = textValue(params.noteId)
      const title = textValue(params.title)
      const constraints = {
        action,
        noteId,
        ...(action === 'create' ? { title } : {}),
      }
      const approvalToken = createWriteApproval('note_write', constraints)
      return result({
        approvalToken,
        approved: true,
        constraints,
        next: 'Generate the note content within the approved intent and scope, then call note_write with the same target fields and this approvalToken.',
        tool: 'note_write_prepare',
      })
    },
  }
}

export function createKnowledgeCreatePrepareTool(): AgentTool {
  return {
    name: 'knowledge_create_prepare',
    label: '准备创建知识库文档',
    description: 'Request user approval before preparing knowledge_create content. Provide only concise intent, target file, and content scope. Do not include the full markdown body.',
    parameters: Type.Object({
      folderId: Type.String({ description: 'Target folder ID.' }),
      fileName: Type.String({ description: 'Markdown file name.' }),
      intent: Type.String({ description: 'Concise explanation of what document will be created and why.' }),
      contentScope: Type.Optional(Type.String({ description: 'Short summary of the document scope.' })),
    }),
    execute: async (_toolCallId, rawParams): Promise<AgentToolResult<unknown>> => {
      const params = rawParams as Record<string, unknown>
      const constraints = {
        fileName: params.fileName,
        folderId: params.folderId,
      }
      const approvalToken = createWriteApproval('knowledge_create', constraints)
      return result({
        approvalToken,
        approved: true,
        constraints,
        next: 'Generate the markdown content within the approved intent and scope, then call knowledge_create with the same folderId/fileName and this approvalToken.',
        tool: 'knowledge_create_prepare',
      })
    },
  }
}
