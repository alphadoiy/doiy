import type { MouseEvent, ReactNode } from 'react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { history, undo, redo } from 'prosemirror-history'
import { keymap } from 'prosemirror-keymap'
import { baseKeymap } from 'prosemirror-commands'
import { schema as basicSchema } from 'prosemirror-schema-basic'
import { Schema } from 'prosemirror-model'
import type { EditorView } from 'prosemirror-view'
import type { SkillMention, RichInputSubmitPayload, RichInputDocument } from '@/shared/ipc'
import { useEditorView } from '../notes/editor/hooks/useEditorView'
import { createPlaceholderPlugin } from '../notes/editor/plugins/placeholderPlugin'

type SkillMenuState = {
  range: { from: number; to: number }
  query: string
  index: number
  rect: { left: number }
}

export interface RichInputProps {
  placeholder?: string
  minHeight?: number
  maxHeight?: number
  fontSize?: string
  paddingX?: string
  paddingTop?: string
  paddingBottom?: string
  autoFocus?: boolean
  onSubmit?: (payload: RichInputSubmitPayload) => void
  onTextChange?: (text: string) => void
  skillOptions?: SkillMention[]
  replaceTextRequest?: { id: number; text: string }
  insertTextRequest?: { id: number; text: string }
  toolbarLeft?: ReactNode
  toolbarRight?: ReactNode
  showToolbar?: boolean
  className?: string
  editorClassName?: string
}

let instanceCounter = 0

const richInputSchema = new Schema({
  nodes: basicSchema.spec.nodes.addBefore('image', 'skillMention', {
    inline: true,
    group: 'inline',
    atom: true,
    selectable: true,
    attrs: {
      slug: {},
      name: {},
      description: { default: '' },
    },
    toDOM: (node) => [
      'span',
      {
        class: 'rich-input-skill-mention',
        'data-skill-slug': node.attrs.slug,
        'data-skill-name': node.attrs.name,
        title: node.attrs.description || node.attrs.name,
      },
      ['span', { class: 'rich-input-skill-mention-icon', 'aria-hidden': 'true' }],
      ['span', { class: 'rich-input-skill-mention-label' }, node.attrs.name],
    ],
    parseDOM: [{
      tag: 'span[data-skill-slug]',
      getAttrs: (dom) => {
        if (!(dom instanceof HTMLElement)) return false
        return {
          slug: dom.dataset.skillSlug,
          name: dom.dataset.skillName ?? dom.textContent?.replace(/^\//, '') ?? dom.dataset.skillSlug,
          description: dom.getAttribute('title') ?? '',
        }
      },
    }],
  }),
  marks: basicSchema.spec.marks,
})

function createDocFromText(text: string) {
  const lines = text.split(/\r?\n/)
  const paragraphs = lines.map((line) => richInputSchema.nodes.paragraph.create(null, line ? richInputSchema.text(line) : undefined))
  return richInputSchema.nodes.doc.create(null, paragraphs)
}

function getTextFromView(view: EditorView): string {
  return serializePayload(view).text
}

function serializePayload(view: EditorView): RichInputSubmitPayload {
  const document: RichInputDocument = { version: 1, nodes: [] }
  const skills = new Map<string, SkillMention>()
  const textChunks: string[] = []

  const appendText = (text: string) => {
    if (!text) return
    textChunks.push(text)
    const last = document.nodes[document.nodes.length - 1]
    if (last?.type === 'text') {
      last.text += text
      return
    }
    document.nodes.push({ type: 'text', text })
  }

  view.state.doc.forEach((block, _offset, index) => {
    if (index > 0) appendText('\n')

    block.forEach((node) => {
      if (node.isText && node.text) {
        appendText(node.text)
        return
      }
      if (node.type.name === 'hard_break') {
        appendText('\n')
        return
      }
      if (node.type.name === 'skillMention') {
        const mention: SkillMention = {
          slug: String(node.attrs.slug),
          name: String(node.attrs.name),
          description: typeof node.attrs.description === 'string' ? node.attrs.description : undefined,
        }
        textChunks.push(mention.name)
        document.nodes.push({ type: 'skill', ...mention })
        skills.set(mention.slug, mention)
      }
    })
  })

  return {
    text: textChunks.join(''),
    skills: Array.from(skills.values()),
    document,
  }
}

function getSkillMenuMatches(skills: SkillMention[], query: string): SkillMention[] {
  const normalized = query.toLowerCase()
  return skills
    .filter((skill) => skill.name.toLowerCase().includes(normalized) || skill.slug.toLowerCase().includes(normalized))
    .slice(0, 8)
}

function findSlashQuery(view: EditorView): { from: number; to: number; query: string } | null {
  const { selection } = view.state
  if (!selection.empty) return null
  const $from = selection.$from
  const textBefore = $from.parent.textBetween(0, $from.parentOffset, undefined, '\ufffc')
  if (!textBefore.startsWith('/')) return null
  const query = textBefore.slice(1)
  if (/\s/.test(query) || query.length > 40) return null
  return {
    from: selection.from - textBefore.length,
    to: selection.from,
    query,
  }
}

function insertSkillMention(view: EditorView, skill: SkillMention, from: number, to: number): void {
  const node = view.state.schema.nodes.skillMention.create({
    slug: skill.slug,
    name: skill.name,
    description: skill.description ?? '',
  })
  const tr = view.state.tr
    .replaceWith(from, to, node)
    .insertText(' ', from + node.nodeSize)
    .scrollIntoView()
  view.dispatch(tr)
  view.focus()
}

export default function RichInput({
  placeholder = '输入内容...',
  minHeight = 40,
  maxHeight = 200,
  fontSize = '14px',
  paddingX = '16px',
  paddingTop = '12px',
  paddingBottom = '8px',
  autoFocus = false,
  onSubmit,
  onTextChange,
  skillOptions = [],
  replaceTextRequest,
  insertTextRequest,
  toolbarLeft,
  toolbarRight,
  showToolbar,
  className = '',
  editorClassName = '',
}: RichInputProps) {
  const hostRef = useRef<HTMLDivElement | null>(null)
  const lastReplaceIdRef = useRef<number | null>(null)
  const lastInsertIdRef = useRef<number | null>(null)
  const onSubmitRef = useRef(onSubmit)
  const onTextChangeRef = useRef(onTextChange)
  const skillOptionsRef = useRef(skillOptions)
  const skillMenuRef = useRef<SkillMenuState | null>(null)
  const [skillMenu, setSkillMenu] = useState<SkillMenuState | null>(null)
  onSubmitRef.current = onSubmit
  onTextChangeRef.current = onTextChange
  skillOptionsRef.current = skillOptions
  skillMenuRef.current = skillMenu

  const hasToolbar = showToolbar ?? (toolbarLeft != null || toolbarRight != null)

  const namespace = useMemo(() => `RichInput-${instanceCounter++}`, [])

  const plugins = useMemo(() => [
    history(),
    keymap({
      'Mod-z': undo,
      'Mod-y': redo,
      'Mod-Shift-z': redo,
    }),
    keymap(baseKeymap),
    createPlaceholderPlugin(placeholder),
  ], [placeholder])

  const handleKeyDown = useMemo(() => {
    return ((view: EditorView, event: KeyboardEvent) => {
      const menu = skillMenuRef.current
      if (menu) {
        const matches = getSkillMenuMatches(skillOptionsRef.current, menu.query)
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          event.preventDefault()
          setSkillMenu({ ...menu, index: (menu.index + (event.key === 'ArrowDown' ? 1 : matches.length - 1)) % Math.max(matches.length, 1) })
          return true
        }
        if (event.key === 'Escape') {
          event.preventDefault()
          setSkillMenu(null)
          return true
        }
        if ((event.key === 'Enter' || event.key === 'Tab') && matches[menu.index]) {
          event.preventDefault()
          insertSkillMention(view, matches[menu.index], menu.range.from, menu.range.to)
          setSkillMenu(null)
          return true
        }
      }
      if (event.key === 'Enter' && event.shiftKey && !event.isComposing) {
        const hardBreak = view.state.schema.nodes.hard_break?.create()
        if (!hardBreak) return false

        event.preventDefault()
        view.dispatch(view.state.tr.replaceSelectionWith(hardBreak).scrollIntoView())
        return true
      }
      if (event.key !== 'Enter' || event.isComposing) return false
      event.preventDefault()
      onSubmitRef.current?.(serializePayload(view))
      const tr = view.state.tr.replaceWith(0, view.state.doc.content.size, createDocFromText('').content)
      view.dispatch(tr)
      setSkillMenu(null)
      return true
    }) as EditorView['props']['handleKeyDown']
  }, [])

  const { view, editorState } = useEditorView(hostRef, {
    schema: richInputSchema,
    plugins,
    attributes: {
      class: 'rich-input-content',
      'data-rich-input-namespace': namespace,
    },
    handleKeyDown,
  })

  // Track text changes via editorState
  useEffect(() => {
    if (!editorState || !view) return
    onTextChangeRef.current?.(getTextFromView(view))
    const match = findSlashQuery(view)
    if (!match || skillOptionsRef.current.length === 0) {
      setSkillMenu(null)
      return
    }
    const coords = view.coordsAtPos(match.to)
    const rootRect = hostRef.current?.closest('.rich-input')?.getBoundingClientRect()
    setSkillMenu({
      range: { from: match.from, to: match.to },
      query: match.query,
      index: 0,
      rect: {
        left: coords.left - (rootRect?.left ?? 0),
      },
    })
  }, [editorState, skillOptions, view])

  // Auto-focus on mount
  useEffect(() => {
    if (autoFocus && view) view.focus()
  }, [autoFocus, view])

  // Handle external text replacement requests
  useEffect(() => {
    if (!replaceTextRequest || !view) return
    if (lastReplaceIdRef.current === replaceTextRequest.id) return

    lastReplaceIdRef.current = replaceTextRequest.id

    const doc = createDocFromText(replaceTextRequest.text)
    const tr = view.state.tr.replaceWith(0, view.state.doc.content.size, doc.content)
    view.dispatch(tr)
    view.focus()
  }, [replaceTextRequest, view])

  useEffect(() => {
    if (!insertTextRequest || !view) return
    if (lastInsertIdRef.current === insertTextRequest.id) return

    lastInsertIdRef.current = insertTextRequest.id
    view.dispatch(view.state.tr.insertText(insertTextRequest.text).scrollIntoView())
    view.focus()
  }, [insertTextRequest, view])

  const handleToolbarRightClickCapture = (event: MouseEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement | null
    const submitTrigger = target?.closest('[data-rich-input-submit="true"]')
    if (!submitTrigger) return
    event.preventDefault()

    if (!view) return

    onSubmitRef.current?.(serializePayload(view))
    const tr = view.state.tr.replaceWith(0, view.state.doc.content.size, createDocFromText('').content)
    view.dispatch(tr)
    setSkillMenu(null)
  }

  const menuItems = useMemo(() => {
    if (!skillMenu) return []
    return getSkillMenuMatches(skillOptions, skillMenu.query)
  }, [skillMenu, skillOptions])

  return (
    <div className={`rich-input ${className}`}>
      {skillMenu && menuItems.length > 0 ? (
        <div
          className="rich-input-skill-menu"
          style={{ left: Math.max(8, Math.min(skillMenu.rect.left, 520)), bottom: 'calc(100% + 6px)' }}
        >
          {menuItems.map((skill, index) => (
            <button
              key={skill.slug}
              type="button"
              className={index === skillMenu.index ? 'is-active' : ''}
              onMouseDown={(event) => {
                event.preventDefault()
                if (!view) return
                insertSkillMention(view, skill, skillMenu.range.from, skillMenu.range.to)
                setSkillMenu(null)
              }}
            >
              <span>/{skill.name}</span>
              {skill.description ? <small>{skill.description}</small> : null}
            </button>
          ))}
        </div>
      ) : null}
      <div className={`rich-input-editor ${editorClassName}`} style={{ minHeight, maxHeight }}>
        <div ref={hostRef} style={{ fontSize, paddingLeft: paddingX, paddingRight: paddingX, paddingTop, paddingBottom, minHeight }} />
      </div>

      {hasToolbar && (
        <div className="rich-input-toolbar">
          <div className="rich-input-toolbar-left">{toolbarLeft}</div>
          <div className="rich-input-toolbar-right" onClickCapture={handleToolbarRightClickCapture}>
            {toolbarRight}
          </div>
        </div>
      )}
    </div>
  )
}
