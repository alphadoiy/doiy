import { Type } from '@earendil-works/pi-ai'
import type { AgentTool, AgentToolResult } from '@earendil-works/pi-agent-core'
import { listNotes, getNote } from '../../notes/NoteService'

export function createNoteReadTool(): AgentTool {
  return {
    name: 'note_read',
    label: '读取笔记',
    description: 'List all notes or read a specific note by ID. Without noteId, returns a list of all notes (id, title, updated_at). With noteId, returns the full note content.',
    parameters: Type.Object({
      noteId: Type.Optional(Type.String({ description: 'Note ID to read. Omit to list all notes.' })),
    }),
    execute: async (_toolCallId, rawParams): Promise<AgentToolResult<unknown>> => {
      const params = rawParams as { noteId?: string }

      if (params.noteId) {
        const note = getNote(params.noteId)
        if (!note) throw new Error(`Note not found: ${params.noteId}`)

        const result = {
          id: note.id,
          title: note.title,
          content: note.content,
          source_document_id: note.source_document_id,
          created_at: note.created_at,
          updated_at: note.updated_at,
        }
        return { content: [{ type: 'text', text: JSON.stringify(result) }], details: result }
      }

      const notes = listNotes()
      const result = notes.map((n) => ({
        id: n.id,
        title: n.title,
        updated_at: n.updated_at,
        hasSourceDocument: !!n.source_document_id,
      }))
      return { content: [{ type: 'text', text: JSON.stringify(result) }], details: result }
    },
  }
}
