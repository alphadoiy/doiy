import { Type } from '@earendil-works/pi-ai'
import type { AgentTool, AgentToolResult } from '@earendil-works/pi-agent-core'
import { createNote, updateNote } from '../../notes/NoteService'
import { isProseMirrorDocJson } from '@/shared/editor/config'
import { consumeWriteApproval } from './writeApprovalStore'

function textValue(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

export function createNoteWriteTool(): AgentTool {
  return {
    name: 'note_write',
    label: '写入笔记',
    description: 'Create a new user-facing note or update an existing note only when the user explicitly asks to write notes. Do not use this for intermediate HTML, generated PDFs, files, script outputs, or Skill artifacts; use file_write for real files so the artifact preview route can surface them.',
    parameters: Type.Object({
      noteId: Type.Optional(Type.String({ description: 'Note ID to update. Omit to create a new note.' })),
      title: Type.Optional(Type.String({ description: 'Note title (required for creation).' })),
      content: Type.Optional(Type.String({ description: 'Note content in plain text or ProseMirror JSON.' })),
      approvalToken: Type.String({ description: 'Token returned by note_write_prepare for this approved note target.' }),
    }),
    execute: async (_toolCallId, rawParams): Promise<AgentToolResult<unknown>> => {
      const params = rawParams as { noteId?: string; title?: string; content?: string; approvalToken?: string }
      const noteId = textValue(params.noteId)
      const title = textValue(params.title)
      consumeWriteApproval('note_write', params.approvalToken, {
        action: noteId ? 'update' : 'create',
        noteId,
        ...(noteId ? {} : { title }),
      })

      if (typeof params.content === 'string') {
        const trimmed = params.content.trim()
        if (trimmed.startsWith('{') && !isProseMirrorDocJson(trimmed)) {
          throw new Error('Invalid JSON content. Provide ProseMirror doc JSON or plain text.')
        }
      }

      if (noteId) {
        const updated = updateNote(noteId, {
          title,
          content: params.content,
        })
        if (!updated) throw new Error(`Note not found: ${noteId}`)

        const result = { action: 'updated', id: updated.id, title: updated.title }
        return { content: [{ type: 'text', text: JSON.stringify(result) }], details: result }
      }

      if (!title) throw new Error('title is required to create a note.')

      const note = createNote({
        title,
        content: params.content,
      })

      const result = { action: 'created', id: note.id, title: note.title }
      return { content: [{ type: 'text', text: JSON.stringify(result) }], details: result }
    },
  }
}
