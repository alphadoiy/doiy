import {
  $convertFromMarkdownString,
  $convertToMarkdownString,
  TRANSFORMERS,
} from '@lexical/markdown'
import type { EditorState } from 'lexical'

export const notesMarkdownTransformers = TRANSFORMERS

export function importMarkdownToEditor(markdown: string): void {
  $convertFromMarkdownString(markdown, notesMarkdownTransformers)
}

export function exportEditorToMarkdown(_editorState: EditorState): string {
  return $convertToMarkdownString(notesMarkdownTransformers)
}
