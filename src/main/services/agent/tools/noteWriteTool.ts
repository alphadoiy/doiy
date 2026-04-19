import { Type } from '@mariozechner/pi-ai'
import type { AgentTool, AgentToolResult } from '@mariozechner/pi-agent-core'
import { createNote, updateNote } from '../../notes/NoteService'
import { isLexicalEditorStateJson, isProseMirrorDocJson } from '@/shared/editor/config'

export function createNoteWriteTool(): AgentTool {
  return {
    name: 'note_write',
    label: '写入笔记',
    description: 'Create a new note or update an existing one. To create, provide title and optionally content. To update, provide noteId and the fields to change.',
    parameters: Type.Object({
      noteId: Type.Optional(Type.String({ description: 'Note ID to update. Omit to create a new note.' })),
      title: Type.Optional(Type.String({ description: 'Note title (required for creation).' })),
      content: Type.Optional(Type.String({ description: 'Note content in plain text or ProseMirror JSON.' })),
    }),
    execute: async (_toolCallId, rawParams): Promise<AgentToolResult<any>> => {
      const params = rawParams as { noteId?: string; title?: string; content?: string }

      if (typeof params.content === 'string') {
        const trimmed = params.content.trim()
        if (trimmed && isLexicalEditorStateJson(trimmed)) {
          throw new Error('Lexical JSON is no longer supported. Provide ProseMirror JSON or plain text.')
        }
        if (trimmed.startsWith('{') && !isProseMirrorDocJson(trimmed) && !isLexicalEditorStateJson(trimmed)) {
          throw new Error('Invalid JSON content. Provide ProseMirror doc JSON or plain text.')
        }
      }

      if (params.noteId) {
        const updated = updateNote(params.noteId, {
          title: params.title,
          content: params.content,
        })
        if (!updated) throw new Error(`Note not found: ${params.noteId}`)

        const result = { action: 'updated', id: updated.id, title: updated.title }
        return { content: [{ type: 'text', text: JSON.stringify(result) }], details: result }
      }

      if (!params.title) throw new Error('title is required to create a note.')

      const note = createNote({
        title: params.title,
        content: params.content,
      })

      const result = { action: 'created', id: note.id, title: note.title }
      return { content: [{ type: 'text', text: JSON.stringify(result) }], details: result }
    },
  }
}
