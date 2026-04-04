import { HistoryPlugin } from '@lexical/react/LexicalHistoryPlugin'
import { ListPlugin } from '@lexical/react/LexicalListPlugin'
import { LinkPlugin } from '@lexical/react/LexicalLinkPlugin'
import { MarkdownShortcutPlugin } from '@lexical/react/LexicalMarkdownShortcutPlugin'
import { notesMarkdownTransformers } from '@/shared/editor/config'

export const notesEditorPlugins = {
  HistoryPlugin,
  ListPlugin,
  LinkPlugin,
  MarkdownShortcutPlugin,
}

export { notesMarkdownTransformers }
