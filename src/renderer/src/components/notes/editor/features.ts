import { HistoryPlugin } from '@lexical/react/LexicalHistoryPlugin'
import { ListPlugin } from '@lexical/react/LexicalListPlugin'
import { LinkPlugin } from '@lexical/react/LexicalLinkPlugin'
import { MarkdownShortcutPlugin } from '@lexical/react/LexicalMarkdownShortcutPlugin'
import { notesMarkdownTransformers } from '@/shared/editor/config'
import { NotesCodeHighlightPlugin } from './CodeHighlightPlugin'
import { CodeBlockMarkdownShortcutPlugin, CodeBlockNormalizationPlugin } from './plugins/CodeBlockBehaviorPlugins'
import { InitialContentPlugin } from './plugins/InitialContentPlugin'
import { ToolbarStatePlugin } from './plugins/ToolbarStatePlugin'

export const notesEditorPlugins = {
  HistoryPlugin,
  ListPlugin,
  LinkPlugin,
  MarkdownShortcutPlugin,
  NotesCodeHighlightPlugin,
}

export const notesEditorBehaviorPlugins = {
  InitialContentPlugin,
  ToolbarStatePlugin,
  CodeBlockMarkdownShortcutPlugin,
  CodeBlockNormalizationPlugin,
}

export { notesMarkdownTransformers }
