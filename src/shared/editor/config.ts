/**
 * Shared ProseMirror editor configuration for both main and renderer processes.
 */

const LOG_TAG = '[editor.config]'

import { Schema } from 'prosemirror-model'
import type { MarkSpec, Node as ProseMirrorNode, NodeSpec } from 'prosemirror-model'
import { schema as basicSchema } from 'prosemirror-schema-basic'
import { addListNodes } from 'prosemirror-schema-list'
import { MarkdownParser, MarkdownSerializer, defaultMarkdownParser, defaultMarkdownSerializer } from 'prosemirror-markdown'
import MarkdownIt from 'markdown-it'

function buildNotesSchema(): Schema {
  const paragraph: NodeSpec = {
    ...basicSchema.spec.nodes.get('paragraph') as NodeSpec,
    toDOM: () => ['p', { class: 'notes-paragraph' }, 0] as const,
  }

  const baseHeading = basicSchema.spec.nodes.get('heading') as NodeSpec
  const heading: NodeSpec = {
    ...baseHeading,
    toDOM: (node) => [`h${node.attrs.level}`, { class: `notes-h${node.attrs.level}` }, 0] as const,
  }

  const blockquote: NodeSpec = {
    ...basicSchema.spec.nodes.get('blockquote') as NodeSpec,
    toDOM: () => ['blockquote', { class: 'notes-quote' }, 0] as const,
  }

  const codeBlock: NodeSpec = {
    ...(basicSchema.spec.nodes.get('code_block') as NodeSpec),
    attrs: {
      language: { default: null },
    },
    parseDOM: [
      {
        tag: 'pre',
        preserveWhitespace: 'full',
        getAttrs: (dom) => {
          const element = dom as HTMLElement
          const code = element.querySelector('code')
          const className = code?.className ?? ''
          const match = className.match(/language-([a-zA-Z0-9_-]+)/)
          const dataLanguage = element.dataset.language ?? code?.dataset.language ?? null
          const language = dataLanguage ?? match?.[1] ?? null
          return { language }
        },
      },
    ],
    toDOM: (node) => {
      const language = typeof node.attrs.language === 'string' && node.attrs.language.trim() ? node.attrs.language.trim() : null
      if (!language) {
        return ['pre', { class: 'notes-code' }, ['code', 0]]
      }
      return ['pre', { class: 'notes-code', 'data-language': language }, ['code', { class: `language-${language}` }, 0]]
    },
  }

  let nodes = basicSchema.spec.nodes
    .update('paragraph', paragraph)
    .update('heading', heading)
    .update('blockquote', blockquote)
    .update('code_block', codeBlock)
  nodes = addListNodes(nodes, 'paragraph block*', 'block')

  const bulletList = nodes.get('bullet_list') as NodeSpec
  nodes = nodes.update('bullet_list', {
    ...bulletList,
    toDOM: () => ['ul', { class: 'notes-ul' }, 0] as const,
  })

  const orderedList = nodes.get('ordered_list') as NodeSpec
  nodes = nodes.update('ordered_list', {
    ...orderedList,
    toDOM: (node) => ['ol', { class: 'notes-ol', ...(node.attrs.order > 1 ? { start: node.attrs.order } : {}) }, 0],
  })

  const listItem = nodes.get('list_item') as NodeSpec
  nodes = nodes.update('list_item', {
    ...listItem,
    toDOM: () => ['li', { class: 'notes-li' }, 0] as const,
  })

  const tableCell: NodeSpec = {
    content: 'inline*',
    isolating: true,
    parseDOM: [{ tag: 'td' }],
    toDOM: () => ['td', { class: 'notes-td' }, 0] as const,
  }

  const tableHeader: NodeSpec = {
    content: 'inline*',
    isolating: true,
    parseDOM: [{ tag: 'th' }],
    toDOM: () => ['th', { class: 'notes-th' }, 0] as const,
  }

  const tableRow: NodeSpec = {
    content: '(table_cell | table_header)*',
    parseDOM: [{ tag: 'tr' }],
    toDOM: () => ['tr', 0] as const,
  }

  const table: NodeSpec = {
    content: 'table_row+',
    group: 'block',
    isolating: true,
    parseDOM: [{ tag: 'table' }],
    toDOM: () => ['table', { class: 'notes-table' }, ['tbody', 0]] as const,
  }

  nodes = nodes
    .addToEnd('table', table)
    .addToEnd('table_row', tableRow)
    .addToEnd('table_header', tableHeader)
    .addToEnd('table_cell', tableCell)

  const annotationMark: MarkSpec = {
    attrs: {
      ids: { default: [] as string[] },
    },
    inclusive: false,
    parseDOM: [
      {
        tag: 'span[data-annotation-ids]',
        getAttrs: (dom) => {
          const raw = (dom as HTMLElement).dataset.annotationIds ?? ''
          const ids = raw
            .split(',')
            .map((item) => item.trim())
            .filter(Boolean)
          return { ids }
        },
      },
    ],
    toDOM: (mark) => {
      const ids = Array.isArray(mark.attrs.ids) ? mark.attrs.ids.filter((item: unknown) => typeof item === 'string' && item.trim()) : []
      return [
        'span',
        {
          class: 'notes-annotation-mark',
          'data-annotation-ids': ids.join(','),
          'data-annotation-state': 'idle',
        },
        0,
      ]
    },
  }

  const marks = basicSchema.spec.marks.addToEnd('annotation', annotationMark)

  return new Schema({ nodes, marks })
}

export const notesSchema = buildNotesSchema()

const markdownTokenizer = new MarkdownIt('commonmark', {
  html: false,
})
markdownTokenizer.enable('table')

const markdownTokens = {
  ...defaultMarkdownParser.tokens,
  table: { block: 'table' },
  thead: { ignore: true },
  tbody: { ignore: true },
  tr: { block: 'table_row' },
  th: { block: 'table_header' },
  td: { block: 'table_cell' },
  fence: {
    block: 'code_block',
    getAttrs: (token: { info?: string }) => {
      const language = token.info?.split(/\s+/)[0]?.trim() ?? ''
      return { language: language || null }
    },
  },
  code_block: {
    block: 'code_block',
    noCloseToken: true,
    getAttrs: () => ({ language: null }),
  },
}

const notesMarkdownParser = new MarkdownParser(notesSchema, markdownTokenizer, markdownTokens)

const notesMarkdownSerializer = new MarkdownSerializer(
  {
    ...defaultMarkdownSerializer.nodes,
    code_block(state, node) {
      state.write('```')
      const language = typeof node.attrs.language === 'string' && node.attrs.language.trim() ? node.attrs.language.trim() : ''
      if (language) {
        state.write(language)
      }
      state.ensureNewLine()
      state.text(node.textContent, false)
      state.ensureNewLine()
      state.write('```')
      state.closeBlock(node)
    },
    table(state, node) {
      node.forEach((row, _offset, i) => {
        const cells: string[] = []
        let isHeader = false
        row.forEach((cell) => {
          if (cell.type.name === 'table_header') isHeader = true
          cells.push(cell.textContent.replace(/\|/g, '\\|'))
        })
        state.write('| ' + cells.join(' | ') + ' |\n')
        if (isHeader) {
          state.write('| ' + cells.map(() => '---').join(' | ') + ' |\n')
        }
      })
      state.closeBlock(node)
    },
    table_row() { /* handled by table */ },
    table_header() { /* handled by table */ },
    table_cell() { /* handled by table */ },
  },
  defaultMarkdownSerializer.marks,
)

let emptyEditorStateJsonCache: string | null = null

export type NoteContentParseErrorCode = 'INVALID_JSON'

export interface NoteContentParseError {
  code: NoteContentParseErrorCode
  message: string
}

export type NoteContentParseResult =
  | {
    ok: true
    normalizedJson: string
    doc: ProseMirrorNode
  }
  | {
    ok: false
    error: NoteContentParseError
  }

function createPlainTextDoc(text: string) {
  const lines = text.split(/\r?\n/)
  const blocks = lines.map((line) => notesSchema.nodes.paragraph.create(null, line ? notesSchema.text(line) : undefined))
  return notesSchema.nodes.doc.create(null, blocks)
}

export function getEmptyNotesEditorStateJson(): string {
  if (emptyEditorStateJsonCache) {
    return emptyEditorStateJsonCache
  }
  emptyEditorStateJsonCache = JSON.stringify(notesSchema.nodes.doc.createAndFill()?.toJSON() ?? { type: 'doc', content: [] })
  return emptyEditorStateJsonCache
}

export function isProseMirrorDocJson(content: string): boolean {
  try {
    const parsed = JSON.parse(content) as { type?: string; content?: unknown }
    return parsed.type === 'doc' && Array.isArray(parsed.content)
  } catch {
    return false
  }
}

function parsePmDocJson(pmJson: string): ProseMirrorNode {
  const parsed = JSON.parse(pmJson)
  return notesSchema.nodeFromJSON(parsed)
}

export function plainTextOrMarkdownToPmJson(markdownOrText: string): string {
  const raw = markdownOrText ?? ''
  try {
    const doc = notesMarkdownParser.parse(raw)
    return JSON.stringify(doc.toJSON())
  } catch (error) {
    console.warn(LOG_TAG, 'plainTextOrMarkdownToPmJson: markdown parse failed, falling back to plain text', { len: raw.length, err: error instanceof Error ? error.message : String(error) })
    const doc = createPlainTextDoc(raw)
    return JSON.stringify(doc.toJSON())
  }
}

export function pmJsonToMarkdown(pmJson: string): string {
  try {
    const doc = parsePmDocJson(pmJson)
    return notesMarkdownSerializer.serialize(doc)
  } catch (error) {
    throw new Error(`ProseMirror to Markdown conversion failed: ${error instanceof Error ? error.message : String(error)}`)
  }
}

export function parseNoteContent(content?: string): NoteContentParseResult {
  const raw = (content ?? '').trim()
  if (!raw) {
    const normalizedJson = getEmptyNotesEditorStateJson()
    return {
      ok: true,
      normalizedJson,
      doc: parsePmDocJson(normalizedJson),
    }
  }

  if (isProseMirrorDocJson(raw)) {
    try {
      const doc = parsePmDocJson(raw)
      return { ok: true, normalizedJson: raw, doc }
    } catch (error) {
      return {
        ok: false,
        error: {
          code: 'INVALID_JSON',
          message: `Invalid ProseMirror JSON: ${error instanceof Error ? error.message : String(error)}`,
        },
      }
    }
  }

  if (raw.startsWith('{')) {
    try {
      JSON.parse(raw)
      return {
        ok: false,
        error: {
          code: 'INVALID_JSON',
          message: 'Unsupported JSON content. Please provide ProseMirror doc JSON or plain text.',
        },
      }
    } catch {
      // Content only appears JSON-like, treat it as plain text/markdown.
    }
  }

  const normalizedJson = plainTextOrMarkdownToPmJson(raw)
  return {
    ok: true,
    normalizedJson,
    doc: parsePmDocJson(normalizedJson),
  }
}

export function normalizeNoteContent(content?: string): string {
  const parsed = parseNoteContent(content)
  if (parsed.ok) {
    return parsed.normalizedJson
  }
  console.error(LOG_TAG, 'normalizeNoteContent: parse failed', { code: parsed.error.code, message: parsed.error.message })
  throw new Error(parsed.error.message)
}
