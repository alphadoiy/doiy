import { Type } from '@earendil-works/pi-ai'
import type { AgentTool, AgentToolResult } from '@earendil-works/pi-agent-core'
import { createDocumentFromText } from '../../knowledge'
import { consumeWriteApproval } from './writeApprovalStore'

export function createKnowledgeCreateTool(): AgentTool {
  return {
    name: 'knowledge_create',
    label: '创建知识库文档',
    description: 'Create a new markdown document in the knowledge base. The document will be automatically indexed for search.',
    parameters: Type.Object({
      folderId: Type.String({ description: 'Folder ID to place the document in.' }),
      fileName: Type.String({ description: 'File name for the document (e.g. "research-notes.md").' }),
      content: Type.String({ description: 'Markdown content of the document.' }),
      approvalToken: Type.String({ description: 'Token returned by knowledge_create_prepare for this approved document target.' }),
    }),
    execute: async (_toolCallId, rawParams): Promise<AgentToolResult<unknown>> => {
      const params = rawParams as { folderId: string; fileName: string; content: string; approvalToken?: string }
      consumeWriteApproval('knowledge_create', params.approvalToken, {
        fileName: params.fileName,
        folderId: params.folderId,
      })

      const doc = createDocumentFromText(params.folderId, params.fileName, params.content)

      const result = {
        action: 'created',
        documentId: doc.id,
        originalName: doc.originalName,
        folderId: doc.folderId,
      }
      return { content: [{ type: 'text', text: JSON.stringify(result) }], details: result }
    },
  }
}
