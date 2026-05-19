import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence } from 'framer-motion'
import { type EditorState, TextSelection } from 'prosemirror-state'
import type { EditorView } from 'prosemirror-view'
import { baseKeymap, setBlockType, toggleMark } from 'prosemirror-commands'
import { history, redo, undo } from 'prosemirror-history'
import { keymap } from 'prosemirror-keymap'
import type { Node as ProseMirrorNode } from 'prosemirror-model'
import { Transform } from 'prosemirror-transform'
import { notesSchema, parseNoteContent, pmJsonToMarkdown } from '@/shared/editor/config'
import type { AnchorPayloadV1 } from '@/shared/ipc'
import { selectThreadsForCurrentNote, useAnnotationsStore, useAiEditStore, type AiSuggestion } from '@/renderer/src/store'
import { getLogger } from '@/renderer/src/lib/logger'
import { useEditorView } from './hooks/useEditorView'
import { createPlaceholderPlugin } from './plugins/placeholderPlugin'
import { createListKeymapPlugin } from './plugins/listKeymapPlugin'
import { createMarkdownInputRulesPlugin } from './plugins/markdownInputRulesPlugin'
import { createBlockKeymapPlugin } from './plugins/blockKeymapPlugin'
import {
  annotationDecoPluginKey,
  createAnnotationDecorationPlugin,
  type AnnotationSyncPayload,
} from './plugins/annotationDecorationPlugin'
import {
  AI_SUGGESTION_ACTION_EVENT,
  EMPTY_AI_DIFF_PAYLOAD,
  aiDiffPluginKey,
  createAiDiffPlugin,
  type AiDiffSyncPayload,
  type AiSuggestionActionDetail,
} from './plugins/aiDiffPlugin'
import { codeBlockNodeView } from './nodeviews/CodeBlockView'
import { ProseMirrorEditorProvider } from './prosemirror-context'
import type { CreateAnnotationIntent } from './plugins/annotations/types'
import { AiEditBar } from './AiEditBar'
import { AiDiffReviewBar } from './AiDiffReviewBar'
import { AiProgressBar } from './AiProgressBar'
import { AiClarifyCard } from './AiClarifyCard'
import { AiPlanReviewCard } from './AiPlanReviewCard'
import { createAiSuggestionsFromDocs, mapAiSuggestions } from './aiSuggestions'
import './ai-edit.css'

const logger = getLogger('notes.editor')

interface NotesEditorShellProps {
  noteId: string
  initialContent: string
  placeholder?: string
  toolbar?: ReactNode
  onContentChange: (pmJson: string) => void
}

const CONTEXT_CHARS = 24

function markdownFromDocJson(docJson: Record<string, unknown>): string | null {
  try {
    return pmJsonToMarkdown(JSON.stringify(docJson))
  } catch {
    return null
  }
}

function applyAcceptedSuggestionToBaseline(
  originalDocJson: Record<string, unknown>,
  previewDoc: ProseMirrorNode,
  suggestion: AiSuggestion,
): Record<string, unknown> {
  const originalDoc = notesSchema.nodeFromJSON(originalDocJson)
  const transform = new Transform(originalDoc)
  transform.replace(
    suggestion.originalFrom,
    suggestion.originalTo,
    previewDoc.slice(suggestion.from, suggestion.to),
  )
  return transform.doc.toJSON() as Record<string, unknown>
}

function createEmptyDoc() {
  return notesSchema.topNodeType.createAndFill() ?? notesSchema.nodes.doc.create(null, [notesSchema.nodes.paragraph.create()])
}

function getNodePath($pos: EditorState['selection']['$from']): number[] {
  const path: number[] = []
  for (let depth = 1; depth <= $pos.depth; depth += 1) {
    path.push($pos.index(depth - 1))
  }
  return path
}

function buildAnchorPayload(state: EditorState, markId: string): AnchorPayloadV1 | null {
  const { from, to, empty, $from, $to } = state.selection
  if (empty || to <= from) return null

  const exact = state.doc.textBetween(from, to, ' ').trim()
  if (!exact) return null

  const prefix = state.doc.textBetween(Math.max(0, from - CONTEXT_CHARS), from, ' ').slice(-CONTEXT_CHARS)
  const suffix = state.doc.textBetween(to, Math.min(state.doc.content.size, to + CONTEXT_CHARS), ' ').slice(0, CONTEXT_CHARS)

  return {
    version: 1,
    runtime: { markIds: [markId] },
    selectors: {
      textQuote: { exact, prefix, suffix },
      nodePath: {
        startPath: getNodePath($from),
        startOffset: $from.parentOffset,
        endPath: getNodePath($to),
        endOffset: $to.parentOffset,
      },
    },
    metadata: {
      createdFrom: 'selection',
      lastResolvedAt: Date.now(),
      lastResolveReason: 'editor-selection-create',
    },
  }
}

function removeAnnotationMarkById(view: EditorView, markId: string): void {
  const annotationMark = notesSchema.marks.annotation
  if (!annotationMark) return

  let tr = view.state.tr
  let changed = false

  view.state.doc.descendants((node, pos) => {
    if (!node.isText) return
    const annotation = node.marks.find((mark) => mark.type === annotationMark)
    if (!annotation) return

    const ids = Array.isArray(annotation.attrs.ids) ? annotation.attrs.ids as string[] : []
    if (!ids.includes(markId)) return

    tr = tr.removeMark(pos, pos + node.nodeSize, annotationMark)
    const nextIds = ids.filter((id) => id !== markId)
    if (nextIds.length > 0) {
      tr = tr.addMark(pos, pos + node.nodeSize, annotationMark.create({ ids: nextIds }))
    }
    changed = true
  })

  if (changed) view.dispatch(tr)
}

function createKeymapPlugin(onOpenAiEdit: () => void) {
  return keymap({
    'Mod-z': undo,
    'Mod-y': redo,
    'Mod-Shift-z': redo,
    'Mod-b': toggleMark(notesSchema.marks.strong),
    'Mod-i': toggleMark(notesSchema.marks.em),
    'Mod-`': toggleMark(notesSchema.marks.code),
    'Shift-Ctrl-7': setBlockType(notesSchema.nodes.code_block),
    'Mod-k': () => {
      onOpenAiEdit()
      return true
    },
  })
}

/**
 * 修复粘贴 HTML 中 <code> 块末尾多余的换行符。
 *
 * 根因：
 *   Slate 等编辑器导出的 HTML 会在 <pre><code>…\n</code></pre> 的文本末尾
 *   附加一个装饰性 \n。在浏览器 HTML 渲染中，<pre> 内尾部的 \n 不会产生额外
 *   空行（CSS white-space: pre 的标准行为）；但 ProseMirror 的 parseDOM 对
 *   code_block 使用了 preserveWhitespace: 'full'，会把该 \n 作为真实内容保留，
 *   导致代码块底部多出一个空行。
 *
 * 修复策略：
 *   在 transformPastedHTML 阶段（ProseMirror 解析 HTML 之前），用正则精确
 *   移除每个 <code>…</code> 中紧贴 </code> 闭合标签前的一个 \n。
 *   - 只移除 </code> 前最后一个 \n，不影响代码正文中的任何换行
 *   - 如果 <code> 内容本身不以 \n 结尾则不做任何修改
 *   - 正则使用 lazy [\s\S]*? 确保在多个 <code> 块时能正确逐个匹配
 */
const TRAILING_NEWLINE_IN_CODE = /(<code[^>]*>)([\s\S]*?)\n(<\/code>)/g

function fixPastedHTML(html: string): string {
  if (!html.includes('<code')) return html
  const fixed = html.replace(TRAILING_NEWLINE_IN_CODE, '$1$2$3')
  if (fixed !== html) {
    logger.debug({ original: html, fixed }, '[paste] stripped trailing \\n from <code> blocks')
  }
  return fixed
}

export function NotesEditorShell({
  noteId,
  initialContent,
  placeholder = '开始输入内容...',
  toolbar,
  onContentChange,
}: NotesEditorShellProps) {
  const contentRef = useRef<HTMLDivElement | null>(null)
  const noteIdRef = useRef(noteId)
  const onContentChangeRef = useRef(onContentChange)
  const editableRef = useRef(true)

  noteIdRef.current = noteId
  onContentChangeRef.current = onContentChange

  const aiEditStatus = useAiEditStore((s) => s.status)
  const aiEditOriginalDocJson = useAiEditStore((s) => s.originalDocJson)
  const aiEditModifiedDocJson = useAiEditStore((s) => s.modifiedDocJson)
  const openBar = useAiEditStore((s) => s.openBar)
  const subscribeAiEditStreamEvents = useAiEditStore((s) => s.subscribeStreamEvents)

  const isAiSuggestionPreviewing = (aiEditStatus === 'running' || aiEditStatus === 'reviewing') && aiEditModifiedDocJson != null
  const suppressAutosaveRef = useRef(false)
  const hasAppliedAiPreviewRef = useRef(false)
  suppressAutosaveRef.current = isAiSuggestionPreviewing

  // Parse initialContent once at mount to avoid the race where the content
  // change tracking effect fires before the content loading effect, which
  // would overwrite the store with an empty doc and trigger an autosave that
  // wipes the real content.
  const [mountDoc] = useState(() => {
    const parsed = parseNoteContent(initialContent)
    return parsed.ok ? parsed.doc : createEmptyDoc()
  })
  const lastSerializedContentRef = useRef(JSON.stringify(mountDoc.toJSON()))
  const prevDocRef = useRef<ProseMirrorNode>(mountDoc)

  const selectThreads = useMemo(() => selectThreadsForCurrentNote(noteId), [noteId])
  const threads = useAnnotationsStore(selectThreads)
  const activeAnnotationId = useAnnotationsStore((state) => state.activeAnnotationId)

  const handleAnnotationClick = useCallback((annotationId: string | null) => {
    useAnnotationsStore.getState().setActiveAnnotationId(annotationId)
  }, [])

  const handleOpenAiEdit = useCallback(() => {
    openBar()
  }, [openBar])

  const plugins = useMemo(() => [
    history(),
    createMarkdownInputRulesPlugin(),
    createListKeymapPlugin(),
    createBlockKeymapPlugin(),
    createKeymapPlugin(handleOpenAiEdit),
    keymap(baseKeymap),
    createPlaceholderPlugin(placeholder),
    createAnnotationDecorationPlugin(handleAnnotationClick),
    createAiDiffPlugin(),
  ], [placeholder, handleAnnotationClick, handleOpenAiEdit])

  const nodeViews = useMemo(() => ({
    code_block: codeBlockNodeView,
  }), [])

  const { view, editorState } = useEditorView(contentRef, {
    schema: notesSchema,
    plugins,
    doc: mountDoc,
    editable: () => editableRef.current,
    attributes: { class: 'notes-editor-content outline-none min-h-[500px]' },
    nodeViews,
    transformPastedHTML: fixPastedHTML,
  })

  const editorError = useMemo(() => {
    if (!view) return null
    return editableRef.current ? null : 'content-error'
  }, [view])

  const isReadOnly = editorError !== null

  // Track content changes via editorState — skip when only the selection changed
  // (ProseMirror reuses the same doc reference for selection-only transactions)
  // Suppress during AI review mode to prevent auto-saving the modified doc before accept.
  useEffect(() => {
    if (!editorState || !view) return

    if (editorState.doc !== prevDocRef.current) {
      prevDocRef.current = editorState.doc
      if (!suppressAutosaveRef.current) {
        const serialized = JSON.stringify(editorState.doc.toJSON())
        if (serialized !== lastSerializedContentRef.current) {
          lastSerializedContentRef.current = serialized
          onContentChangeRef.current(serialized)
        }
      }
    }

    // Detect active annotation from cursor position (runs on every state change)
    const annotationMark = notesSchema.marks.annotation
    if (annotationMark) {
      const marks = editorState.selection.$from.marks()
      const mark = marks.find((m) => m.type === annotationMark)
      const ids = mark?.attrs.ids
      const nextActiveId = Array.isArray(ids) ? ids.find((id: unknown) => typeof id === 'string') ?? null : null
      useAnnotationsStore.getState().setActiveAnnotationId(nextActiveId)
    }
  }, [editorState, view])

  // Load/replace document content
  const [editorErrorState, setEditorError] = [editorError, useCallback((err: string | null) => {
    if (err) {
      editableRef.current = false
    } else {
      editableRef.current = true
    }
    // Force editable update on view
    view?.setProps({ editable: () => editableRef.current })
  }, [view])]

  useEffect(() => {
    if (!view) return

    const parsed = parseNoteContent(initialContent)
    if (!parsed.ok) {
      editableRef.current = false
      view.setProps({ editable: () => editableRef.current })
      setEditorError(parsed.error.message)
      useAnnotationsStore.getState().setActiveAnnotationId(null)

      const emptyDoc = createEmptyDoc()
      const serialized = JSON.stringify(emptyDoc.toJSON())
      lastSerializedContentRef.current = serialized

      const currentSerialized = JSON.stringify(view.state.doc.toJSON())
      if (currentSerialized !== serialized) {
        let tr = view.state.tr.replaceWith(0, view.state.doc.content.size, emptyDoc.content)
        tr = tr.setSelection(TextSelection.atStart(tr.doc)).setMeta('addToHistory', false)
        view.dispatch(tr)
      }
      logger.warn({ noteId, code: parsed.error.code }, 'note content cannot be edited')
      return
    }

    editableRef.current = true
    view.setProps({ editable: () => editableRef.current })
    setEditorError(null)

    const nextSerialized = JSON.stringify(parsed.doc.toJSON())
    const currentSerialized = JSON.stringify(view.state.doc.toJSON())
    lastSerializedContentRef.current = nextSerialized

    if (currentSerialized !== nextSerialized) {
      let tr = view.state.tr.replaceWith(0, view.state.doc.content.size, parsed.doc.content)
      tr = tr.setSelection(TextSelection.atStart(tr.doc)).setMeta('addToHistory', false)
      view.dispatch(tr)
    }
    logger.debug({ noteId, nodeSize: parsed.doc.nodeSize }, 'note content applied')
  }, [initialContent, noteId, view, setEditorError])

  // Sync annotation statuses + activeAnnotationId into plugin state via transaction meta
  useEffect(() => {
    if (!view) return

    const payload: AnnotationSyncPayload = {
      statuses: new Map(threads.map((thread) => [thread.annotation.id, thread.annotation.status])),
      activeAnnotationId: editableRef.current ? activeAnnotationId : null,
    }
    const tr = view.state.tr
      .setMeta(annotationDecoPluginKey, payload)
      .setMeta('addToHistory', false)
    view.dispatch(tr)
  }, [threads, activeAnnotationId, view])

  // Scroll active annotation into view
  useEffect(() => {
    if (!activeAnnotationId || !editableRef.current) return
    if (!view) return
    const target = view.dom.querySelector<HTMLElement>(`.notes-annotation-mark[data-annotation-ids*="${activeAnnotationId}"]`)
    target?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' })
  }, [activeAnnotationId, view])

  const handleCreateAnnotation = useCallback((payload?: CreateAnnotationIntent) => {
    if (!editableRef.current || !view) return

    const { state } = view
    const { from, to, empty } = state.selection
    if (empty || to <= from) return

    const annotationMark = notesSchema.marks.annotation
    if (!annotationMark) return

    const markId = crypto.randomUUID()
    const anchor = buildAnchorPayload(state, markId)
    if (!anchor) {
      logger.warn({ from, to }, 'handleCreateAnnotation: anchor build failed')
      return
    }

    const tr = state.tr.addMark(from, to, annotationMark.create({ ids: [markId] }))
    view.dispatch(tr)

    void useAnnotationsStore
      .getState()
      .createFromSelection(noteIdRef.current, anchor, payload?.draftComment)
      .then((thread) => {
        if (!thread) {
          logger.warn({ markId }, 'handleCreateAnnotation: backend failed, removing mark')
          removeAnnotationMarkById(view, markId)
        }
      })
  }, [view])

  // Subscribe to AI edit stream events
  useEffect(() => {
    const unsub = subscribeAiEditStreamEvents()
    return () => { unsub() }
  }, [subscribeAiEditStreamEvents])

  const resolveAiSuggestion = useCallback((suggestionId: string, action: 'accept' | 'reject') => {
    if (!view) return

    const pluginState = aiDiffPluginKey.getState(view.state)
    const suggestions = pluginState?.payload.suggestions ?? useAiEditStore.getState().suggestions
    const suggestion = suggestions.find((item) => item.id === suggestionId)
    if (!suggestion) return

    let tr = view.state.tr
    let remainingSuggestions = suggestions.filter((item) => item.id !== suggestionId)

    if (action === 'reject') {
      const originalDocJson = useAiEditStore.getState().originalDocJson
      if (!originalDocJson) return

      const originalDoc = notesSchema.nodeFromJSON(originalDocJson)
      tr = tr.replace(
        suggestion.from,
        suggestion.to,
        originalDoc.slice(suggestion.originalFrom, suggestion.originalTo),
      )

      remainingSuggestions = mapAiSuggestions(remainingSuggestions, tr.mapping)
    }

    const nextPayload: AiDiffSyncPayload = {
      suggestions: remainingSuggestions,
      isReviewing: remainingSuggestions.length > 0,
      canResolve: true,
    }

    tr = tr
      .setMeta(aiDiffPluginKey, nextPayload)
      .setMeta('addToHistory', false)
    view.dispatch(tr)

    const isRunning = useAiEditStore.getState().status === 'running'

    if (isRunning) {
      const currentOriginalDocJson = useAiEditStore.getState().originalDocJson
      if (!currentOriginalDocJson) return

      let nextOriginalDocJson = currentOriginalDocJson
      if (action === 'accept') {
        nextOriginalDocJson = applyAcceptedSuggestionToBaseline(currentOriginalDocJson, view.state.doc, suggestion)
      }

      const nextOriginalMarkdown = markdownFromDocJson(nextOriginalDocJson)
      if (!nextOriginalMarkdown) {
        useAiEditStore.setState({ status: 'error', error: 'Failed to update AI edit baseline' })
        return
      }

      const currentPreviewDocJson = view.state.doc.toJSON() as Record<string, unknown>
      const nextSuggestions = createAiSuggestionsFromDocs(
        notesSchema.nodeFromJSON(nextOriginalDocJson),
        view.state.doc,
      )
      const nextPayload: AiDiffSyncPayload = {
        suggestions: nextSuggestions,
        isReviewing: nextSuggestions.length > 0,
        canResolve: true,
      }
      view.dispatch(view.state.tr
        .setMeta(aiDiffPluginKey, nextPayload)
        .setMeta('addToHistory', false))

      useAiEditStore.setState({
        originalDocJson: nextOriginalDocJson,
        originalMarkdown: nextOriginalMarkdown,
        modifiedDocJson: nextSuggestions.length > 0 ? currentPreviewDocJson : null,
        suggestions: nextSuggestions,
      })
      return
    }

    if (remainingSuggestions.length === 0) {
      useAiEditStore.getState().acceptAll()
    } else {
      useAiEditStore.getState().setSuggestions(remainingSuggestions)
    }
  }, [view])

  useEffect(() => {
    const host = contentRef.current
    if (!host) return

    const handleSuggestionAction = (event: Event) => {
      const customEvent = event as CustomEvent<AiSuggestionActionDetail>
      const { id, action } = customEvent.detail ?? {}
      if (!id) return
      resolveAiSuggestion(id, action)
    }

    host.addEventListener(AI_SUGGESTION_ACTION_EVENT, handleSuggestionAction)
    return () => {
      host.removeEventListener(AI_SUGGESTION_ACTION_EVENT, handleSuggestionAction)
    }
  }, [resolveAiSuggestion])

  // Apply modified doc and AI suggestion decorations while AI drafts are streaming
  // and when entering review mode.
  // This mirrors Tiptap's review flow: keep a previous-doc snapshot, apply the
  // AI result as the current doc, then review the differences against that snapshot.
  useEffect(() => {
    if (!view || !isAiSuggestionPreviewing || !aiEditOriginalDocJson || !aiEditModifiedDocJson) return

    const originalDoc = notesSchema.nodeFromJSON(aiEditOriginalDocJson)
    const modifiedDoc = notesSchema.nodeFromJSON(aiEditModifiedDocJson)
    const suggestions = createAiSuggestionsFromDocs(originalDoc, modifiedDoc)
    useAiEditStore.getState().setSuggestions(suggestions)

    const diffPayload: AiDiffSyncPayload = {
      suggestions,
      isReviewing: true,
      canResolve: true,
    }

    let tr = view.state.tr.setMeta(aiDiffPluginKey, diffPayload).setMeta('addToHistory', false)
    if (!view.state.doc.eq(modifiedDoc)) {
      tr = tr.replaceWith(0, view.state.doc.content.size, modifiedDoc.content)
      tr = tr.setSelection(TextSelection.atStart(tr.doc))
    }
    view.dispatch(tr)
    hasAppliedAiPreviewRef.current = true

    editableRef.current = false
    view.setProps({ editable: () => false })
  }, [isAiSuggestionPreviewing, aiEditOriginalDocJson, aiEditModifiedDocJson, aiEditStatus, view])

  const restoreAiPreviewSnapshot = useCallback(() => {
    if (!view || !hasAppliedAiPreviewRef.current) return

    const originalDocJson = useAiEditStore.getState().originalDocJson
    const originalDoc = originalDocJson ? notesSchema.nodeFromJSON(originalDocJson) : mountDoc
    let tr = view.state.tr.replaceWith(0, view.state.doc.content.size, originalDoc.content)
    tr = tr
      .setSelection(TextSelection.atStart(tr.doc))
      .setMeta(aiDiffPluginKey, EMPTY_AI_DIFF_PAYLOAD)
      .setMeta('addToHistory', false)
    view.dispatch(tr)

    editableRef.current = true
    hasAppliedAiPreviewRef.current = false
    view.setProps({ editable: () => true })
  }, [mountDoc, view])

  useEffect(() => {
    if (isAiSuggestionPreviewing) return
    if (aiEditStatus !== 'running' && aiEditStatus !== 'error') return
    restoreAiPreviewSnapshot()
  }, [aiEditStatus, isAiSuggestionPreviewing, restoreAiPreviewSnapshot])

  // Handle accept / reject resolution
  const aiEditResolution = useAiEditStore((s) => s.resolution)
  useEffect(() => {
    if (!view || aiEditResolution === 'none') return

    if (aiEditResolution === 'accepted') {
      let tr = view.state.tr.setMeta(aiDiffPluginKey, EMPTY_AI_DIFF_PAYLOAD).setMeta('addToHistory', false)
      view.dispatch(tr)

      editableRef.current = true
      hasAppliedAiPreviewRef.current = false
      view.setProps({ editable: () => true })

      const serialized = JSON.stringify(view.state.doc.toJSON())
      lastSerializedContentRef.current = serialized
      onContentChangeRef.current(serialized)
    } else if (aiEditResolution === 'rejected') {
      const originalDocJson = useAiEditStore.getState().originalDocJson
      if (originalDocJson) {
        restoreAiPreviewSnapshot()
        const serialized = JSON.stringify(view.state.doc.toJSON())
        lastSerializedContentRef.current = serialized
      }
    }

    useAiEditStore.setState({ resolution: 'none', originalDocJson: null })
  }, [aiEditResolution, restoreAiPreviewSnapshot, view])

  // Compute error message for display
  const displayError = useMemo(() => {
    if (!view) return null
    if (editableRef.current || isAiSuggestionPreviewing) return null
    const parsed = parseNoteContent(initialContent)
    if (!parsed.ok) return parsed.error.message
    return null
  }, [view, initialContent, editorState, isAiSuggestionPreviewing])

  const contextValue = useMemo(() => ({
    view,
    editorState,
    isReadOnly,
    editorError: displayError,
    onCreateAnnotation: handleCreateAnnotation,
    isAiReviewing: isAiSuggestionPreviewing,
    onOpenAiEdit: handleOpenAiEdit,
  }), [view, editorState, isReadOnly, displayError, handleCreateAnnotation, isAiSuggestionPreviewing, handleOpenAiEdit])

  return (
    <ProseMirrorEditorProvider value={contextValue}>
      <div className="notes-editor-shell">
        {toolbar}
        <div className="flex-1 overflow-y-auto relative">
          <div className="notes-editor-page">
            {displayError ? (
              <div className="mb-4 rounded-lg border border-[var(--kb-danger-fg)]/25 bg-[var(--kb-danger-bg)] p-3 text-sm text-[var(--kb-danger-fg)]">
                当前笔记内容无法在 ProseMirror 编辑器中打开：{displayError}
              </div>
            ) : null}
            <div ref={contentRef} />
          </div>
        </div>
        <AnimatePresence>
          <AiClarifyCard key="ai-clarify-card" />
          <AiPlanReviewCard key="ai-plan-review-card" />
          <div className="ai-floating-layer" key="ai-floating-layer">
            <AiProgressBar key="ai-progress-bar" />
            <AiEditBar key="ai-edit-bar" />
            <AiDiffReviewBar key="ai-diff-review-bar" />
          </div>
        </AnimatePresence>
      </div>
    </ProseMirrorEditorProvider>
  )
}
