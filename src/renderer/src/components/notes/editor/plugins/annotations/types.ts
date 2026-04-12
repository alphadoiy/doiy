import { createCommand } from 'lexical'

export interface CreateAnnotationIntent {
  draftComment?: string
}

export interface AnnotationPluginSharedProps {
  noteId: string
}

export const CREATE_ANNOTATION_COMMAND = createCommand<CreateAnnotationIntent>('CREATE_ANNOTATION_COMMAND')
