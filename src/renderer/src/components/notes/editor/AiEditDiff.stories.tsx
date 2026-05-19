import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { EditorState, TextSelection } from 'prosemirror-state'
import { EditorView } from 'prosemirror-view'
import { baseKeymap } from 'prosemirror-commands'
import { keymap } from 'prosemirror-keymap'
import type { Node as ProseMirrorNode } from 'prosemirror-model'
import { Transform } from 'prosemirror-transform'
import { notesSchema, plainTextOrMarkdownToPmJson } from '@/shared/editor/config'
import { useAiEditStore, type AiSuggestion } from '@/renderer/src/store'
import {
  AI_SUGGESTION_ACTION_EVENT,
  EMPTY_AI_DIFF_PAYLOAD,
  aiDiffPluginKey,
  createAiDiffPlugin,
  type AiDiffSyncPayload,
  type AiSuggestionActionDetail,
} from './plugins/aiDiffPlugin'
import { createAiSuggestionsFromDocs, mapAiSuggestions } from './aiSuggestions'
import { AiDiffReviewBar } from './AiDiffReviewBar'
import './ai-edit.css'

export default {
  title: 'Notes/AI Edit Diff',
}

// ── Fixtures ──────────────────────────────────────────────────────────────────

const ORIGINAL_MD = `# 庐山游记

"不识庐山真面目，只缘身在此山中。"

苏轼的千古名句，早已在我心中播下了向往的种子。终于，在这个初秋时节，我踏上了这片被文人墨客吟咏了千年的神奇土地。

## 云雾缭绕

来到庐山，怎能不品尝著名的庐山云雾茶？在一家茶室里，我点了一壶云雾茶。茶叶条索紧细，色泽翠绿，冲泡后香气清高持久，滋味鲜爽回甘。

## 三叠泉瀑布

三叠泉被誉为"庐山第一奇观"。瀑布分三叠飞泻而下，总落差达一百多米。站在观瀑台上，水雾扑面而来，凉爽宜人。`

const MODIFIED_MD = `# 庐山游记

"不识庐山真面目，只缘身在此山中。"

苏轼的这句千古名句，早已在我心中埋下了向往的种子。终于，在这个初秋时节，我踏上了这片被文人墨客吟咏了千年的神奇土地。

## 云雾缭绕

来到庐山，怎能不品尝一下著名的庐山云雾茶？在一家古朴的茶室里，我点了一壶云雾茶。茶叶条索紧细，色泽翠绿，冲泡后香气清高持久，滋味鲜爽回甘，令人回味无穷。

## 三叠泉瀑布

三叠泉素有"庐山第一奇观"的美誉。瀑布分三叠飞泻而下，总落差达一百五十五米。站在观瀑台上，水雾扑面而来，清凉宜人，仿佛置身仙境。`

const STREAMING_DRAFT_MD = `# 庐山游记

"不识庐山真面目，只缘身在此山中。"

苏轼的这句千古名句，早已在我心中埋下了向往的种子。终于，在这个初秋时节，我踏上了这片被文人墨客吟咏了千年的神奇土地。

## 云雾缭绕

来到庐山，怎能不品尝一下著名的庐山云雾茶？在一家古朴的茶室里，我点了一壶云雾茶。茶叶条索紧细，色泽翠绿，冲泡后香气清高持久，滋味鲜爽回甘，令人回味无穷。

## 三叠泉瀑布

三叠泉素有"庐山第一奇观"的美誉。瀑布分三叠飞泻而下，总落差达一百五十五米。站在观瀑台上，水雾扑面而来，清凉宜人，仿佛置身仙境。

## 日出

次日清晨，我们登上含鄱口观赏日出。天边渐渐泛起鱼肚白，随后一轮红日从云海中喷薄而出，霞光万道，蔚为壮观。`

const HEADING_AND_LOWER_MD = `# 初秋庐山行记

"不识庐山真面目，只缘身在此山中。"

苏轼的千古名句，早已在我心中播下了向往的种子。终于，在这个初秋时节，我踏上了这片被文人墨客吟咏了千年的神奇土地。

## 云雾缭绕

来到庐山，怎能不品尝著名的庐山云雾茶？在一家茶室里，我点了一壶云雾茶。茶叶条索紧细，色泽翠绿，冲泡后香气清高持久，滋味鲜爽回甘。

## 三叠泉瀑布

三叠泉素有"庐山第一奇观"的美誉。瀑布分三叠飞泻而下，总落差达一百五十五米。站在观瀑台上，水雾扑面而来，清凉宜人。`

const HEADING_AND_FIRST_PARAGRAPH_MD = `# 初秋庐山行记

"不识庐山真面目，只缘身在此山中。"

苏轼的这句千古名句，早已在我心中埋下了向往的种子。终于，在这个初秋时节，我踏上了这片被文人墨客吟咏了千年的神奇土地。

## 云雾缭绕

来到庐山，怎能不品尝著名的庐山云雾茶？在一家茶室里，我点了一壶云雾茶。茶叶条索紧细，色泽翠绿，冲泡后香气清高持久，滋味鲜爽回甘。

## 三叠泉瀑布

三叠泉被誉为"庐山第一奇观"。瀑布分三叠飞泻而下，总落差达一百多米。站在观瀑台上，水雾扑面而来，凉爽宜人。`

const UPPER_AND_LOWER_MD = `# 庐山游记

"不识庐山真面目，只缘身在此山中。"

苏轼的这句千古名句，早已在我心中埋下了向往的种子。终于，在这个初秋时节，我踏上了这片被文人墨客吟咏了千年的神奇土地。

## 云雾缭绕

来到庐山，怎能不品尝著名的庐山云雾茶？在一家茶室里，我点了一壶云雾茶。茶叶条索紧细，色泽翠绿，冲泡后香气清高持久，滋味鲜爽回甘。

## 三叠泉瀑布

三叠泉素有"庐山第一奇观"的美誉。瀑布分三叠飞泻而下，总落差达一百五十五米。站在观瀑台上，水雾扑面而来，清凉宜人，仿佛置身仙境。`

const INSERT_EDIT_DELETE_MD = `# 庐山游记

出发前，我特意查了天气，只盼能遇上一场云海。

"不识庐山真面目，只缘身在此山中。"

苏轼的千古名句，早已在我心中播下了向往的种子。终于，在这个初秋时节，我踏上了这片被文人墨客吟咏了千年的神奇土地。

## 云雾缭绕

来到庐山，怎能不品尝一下著名的庐山云雾茶？在一家古朴的茶室里，我点了一壶云雾茶。茶叶条索紧细，色泽翠绿，冲泡后香气清高持久，滋味鲜爽回甘。

## 三叠泉瀑布`

const HEADING_LEVEL_MD = `# 庐山游记

"不识庐山真面目，只缘身在此山中。"

苏轼的千古名句，早已在我心中播下了向往的种子。终于，在这个初秋时节，我踏上了这片被文人墨客吟咏了千年的神奇土地。

### 云雾缭绕

来到庐山，怎能不品尝著名的庐山云雾茶？在一家茶室里，我点了一壶云雾茶。茶叶条索紧细，色泽翠绿，冲泡后香气清高持久，滋味鲜爽回甘。

## 三叠泉瀑布

三叠泉被誉为"庐山第一奇观"。瀑布分三叠飞泻而下，总落差达一百多米。站在观瀑台上，水雾扑面而来，凉爽宜人。`

const DIFF_SCENARIOS = [
  { label: 'Default body edits', markdown: MODIFIED_MD },
  { label: 'Heading + lower body', markdown: HEADING_AND_LOWER_MD },
  { label: 'Heading + first paragraph', markdown: HEADING_AND_FIRST_PARAGRAPH_MD },
  { label: 'Upper + lower body', markdown: UPPER_AND_LOWER_MD },
  { label: 'Insert + edit + delete', markdown: INSERT_EDIT_DELETE_MD },
  { label: 'Heading level change', markdown: HEADING_LEVEL_MD },
]

function markdownToDocJson(md: string): Record<string, unknown> {
  return JSON.parse(plainTextOrMarkdownToPmJson(md)) as Record<string, unknown>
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

function previewText(text: string): string {
  return text.replace(/\s+/g, ' ').trim().slice(0, 48)
}

// ── Mini Editor ──────────────────────────────────────────────────────────────

function useMiniEditor(initialDoc: import('prosemirror-model').Node) {
  const hostRef = useRef<HTMLDivElement>(null)
  const viewRef = useRef<EditorView | null>(null)
  const [, setTick] = useState(0)

  useEffect(() => {
    const host = hostRef.current
    if (!host) return

    const state = EditorState.create({
      schema: notesSchema,
      doc: initialDoc,
      plugins: [
        keymap(baseKeymap),
        createAiDiffPlugin(),
      ],
    })

    const view = new EditorView(host, {
      state,
      editable: () => false,
      dispatchTransaction(tr) {
        const next = view.state.apply(tr)
        view.updateState(next)
        setTick((t) => t + 1)
      },
    })

    viewRef.current = view
    setTick((t) => t + 1)

    return () => {
      view.destroy()
      viewRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return { hostRef, view: viewRef.current }
}

// ── Story Component ──────────────────────────────────────────────────────────

function AiEditDiffDebugger() {
  const originalDocJson = useMemo(() => markdownToDocJson(ORIGINAL_MD), [])
  const modifiedDocJson = useMemo(() => markdownToDocJson(MODIFIED_MD), [])
  const scenarioDocJsons = useMemo(() => DIFF_SCENARIOS.map((scenario) => ({
    label: scenario.label,
    docJson: markdownToDocJson(scenario.markdown),
  })), [])
  const streamingDocJson = useMemo(() => markdownToDocJson(STREAMING_DRAFT_MD), [])

  const originalDoc = useMemo(() => notesSchema.nodeFromJSON(originalDocJson), [originalDocJson])
  const modifiedDoc = useMemo(() => notesSchema.nodeFromJSON(modifiedDocJson), [modifiedDocJson])

  const { hostRef, view } = useMiniEditor(originalDoc)

  const [currentOriginalJson, setCurrentOriginalJson] = useState(originalDocJson)
  const [currentModifiedJson, setCurrentModifiedJson] = useState<Record<string, unknown> | null>(null)
  const [suggestions, setSuggestions] = useState<AiSuggestion[]>([])
  const [isStreaming, setIsStreaming] = useState(false)
  const [log, setLog] = useState<string[]>([])
  const originalStoreActionsRef = useRef<{
    acceptAll: () => void
    rejectAll: () => void
  } | null>(null)

  const addLog = useCallback((msg: string) => {
    setLog((prev) => [`[${new Date().toLocaleTimeString()}] ${msg}`, ...prev].slice(0, 30))
  }, [])

  // ── Sync store for AiDiffReviewBar ──
  useEffect(() => {
    useAiEditStore.setState({
      status: currentModifiedJson ? (isStreaming ? 'running' : 'reviewing') : 'idle',
      suggestions,
      originalDocJson: currentOriginalJson,
      modifiedDocJson: currentModifiedJson,
    })
    return () => {
      useAiEditStore.setState({
        status: 'idle',
        suggestions: [],
        originalDocJson: null,
        modifiedDocJson: null,
      })
    }
  }, [currentModifiedJson, currentOriginalJson, suggestions, isStreaming])

  // ── Apply diff to editor ──
  const applyDiff = useCallback((origJson: Record<string, unknown>, modJson: Record<string, unknown>, canResolve: boolean) => {
    if (!view) return []
    const orig = notesSchema.nodeFromJSON(origJson)
    const mod = notesSchema.nodeFromJSON(modJson)
    const newSuggestions = createAiSuggestionsFromDocs(orig, mod)
    setSuggestions(newSuggestions)

    const payload: AiDiffSyncPayload = {
      suggestions: newSuggestions,
      isReviewing: true,
      canResolve,
    }

    let tr = view.state.tr.setMeta(aiDiffPluginKey, payload).setMeta('addToHistory', false)
    if (!view.state.doc.eq(mod)) {
      tr = tr.replaceWith(0, view.state.doc.content.size, mod.content)
      tr = tr.setSelection(TextSelection.atStart(tr.doc))
    }
    view.dispatch(tr)

    addLog(`Applied diff: ${newSuggestions.length} suggestions (canResolve=${canResolve})`)
    return newSuggestions
  }, [view, addLog])

  const clearDiff = useCallback(() => {
    if (!view) return
    const doc = notesSchema.nodeFromJSON(currentOriginalJson)
    let tr = view.state.tr.replaceWith(0, view.state.doc.content.size, doc.content)
    tr = tr
      .setSelection(TextSelection.atStart(tr.doc))
      .setMeta(aiDiffPluginKey, EMPTY_AI_DIFF_PAYLOAD)
      .setMeta('addToHistory', false)
    view.dispatch(tr)
    setSuggestions([])
    setCurrentModifiedJson(null)
    setIsStreaming(false)
    addLog('Cleared diff, restored original')
  }, [view, currentOriginalJson, addLog])

  // ── Actions ──
  const handleShowDiff = useCallback((nextModifiedJson = modifiedDocJson, label = 'default') => {
    setCurrentModifiedJson(nextModifiedJson)
    setIsStreaming(false)
    applyDiff(currentOriginalJson, nextModifiedJson, true)
    addLog(`Scenario: ${label}`)
  }, [modifiedDocJson, currentOriginalJson, applyDiff, addLog])

  const handleSimulateStream = useCallback(() => {
    setIsStreaming(true)
    // Phase 1: show partial diff
    setCurrentModifiedJson(modifiedDocJson)
    applyDiff(currentOriginalJson, modifiedDocJson, true)
    addLog('Streaming phase 1: partial modifications')

    // Phase 2: after delay, add more content (simulates new draft)
    setTimeout(() => {
      setCurrentModifiedJson(streamingDocJson)
      applyDiff(currentOriginalJson, streamingDocJson, true)
      addLog('Streaming phase 2: added new section')
    }, 2000)

    // Phase 3: complete
    setTimeout(() => {
      setIsStreaming(false)
      addLog('Stream completed → reviewing')
    }, 3500)
  }, [modifiedDocJson, streamingDocJson, currentOriginalJson, applyDiff, addLog])

  // ── Per-suggestion resolve ──
  const resolveSuggestion = useCallback((suggestionId: string, action: 'accept' | 'reject') => {
    if (!view) return

    const pluginState = aiDiffPluginKey.getState(view.state)
    const currentSuggestions = pluginState?.payload.suggestions ?? suggestions
    const suggestion = currentSuggestions.find((s) => s.id === suggestionId)
    if (!suggestion) return

    let tr = view.state.tr
    let remaining = currentSuggestions.filter((s) => s.id !== suggestionId)

    if (action === 'reject') {
      const origDoc = notesSchema.nodeFromJSON(currentOriginalJson)
      tr = tr.replace(
        suggestion.from,
        suggestion.to,
        origDoc.slice(suggestion.originalFrom, suggestion.originalTo),
      )
      remaining = mapAiSuggestions(remaining, tr.mapping)
    }

    const nextPayload: AiDiffSyncPayload = {
      suggestions: remaining,
      isReviewing: remaining.length > 0,
      canResolve: true,
    }

    tr = tr.setMeta(aiDiffPluginKey, nextPayload).setMeta('addToHistory', false)
    view.dispatch(tr)

    addLog(`${action === 'accept' ? '✓ Accepted' : '✗ Rejected'} ${suggestionId} — ${remaining.length} remaining`)

    if (isStreaming) {
      const nextOriginalJson = action === 'accept'
        ? applyAcceptedSuggestionToBaseline(currentOriginalJson, view.state.doc, suggestion)
        : currentOriginalJson
      const nextModifiedJson = view.state.doc.toJSON() as Record<string, unknown>
      const nextSuggestions = createAiSuggestionsFromDocs(
        notesSchema.nodeFromJSON(nextOriginalJson),
        view.state.doc,
      )
      const refreshedPayload: AiDiffSyncPayload = {
        suggestions: nextSuggestions,
        isReviewing: nextSuggestions.length > 0,
        canResolve: true,
      }
      view.dispatch(view.state.tr
        .setMeta(aiDiffPluginKey, refreshedPayload)
        .setMeta('addToHistory', false))
      setCurrentOriginalJson(nextOriginalJson)
      setCurrentModifiedJson(nextSuggestions.length > 0 ? nextModifiedJson : null)
      setSuggestions(nextSuggestions)
      addLog(`Rebuilt streaming baseline — ${nextSuggestions.length} remaining`)
      return
    }

    setSuggestions(remaining)
    if (remaining.length === 0) {
      clearDiff()
      addLog('All resolved — finalized')
    }
  }, [view, suggestions, currentOriginalJson, isStreaming, clearDiff, addLog])

  // ── Listen to suggestion action events from decorations ──
  useEffect(() => {
    const host = hostRef.current
    if (!host) return

    const handler = (event: Event) => {
      const { id, action } = (event as CustomEvent<AiSuggestionActionDetail>).detail ?? {}
      if (!id) return
      resolveSuggestion(id, action)
    }

    host.addEventListener(AI_SUGGESTION_ACTION_EVENT, handler)
    return () => host.removeEventListener(AI_SUGGESTION_ACTION_EVENT, handler)
  }, [resolveSuggestion])

  // ── Accept all / reject all (for bar buttons) ──
  useEffect(() => {
    originalStoreActionsRef.current ??= {
      acceptAll: useAiEditStore.getState().acceptAll,
      rejectAll: useAiEditStore.getState().rejectAll,
    }

    useAiEditStore.setState({
      acceptAll: () => {
        if (isStreaming) {
          // Accept as new baseline, keep streaming
          const docJson = view?.state.doc.toJSON() as Record<string, unknown>
          if (docJson) setCurrentOriginalJson(docJson)
          setCurrentModifiedJson(null)
          setSuggestions([])
          if (view) {
            const tr = view.state.tr
              .setMeta(aiDiffPluginKey, EMPTY_AI_DIFF_PAYLOAD)
              .setMeta('addToHistory', false)
            view.dispatch(tr)
          }
          addLog('✓ Accept all (streaming) — new baseline set, stream continues')
        } else {
          clearDiff()
          addLog('✓ Accept all — finalized')
        }
      },
      rejectAll: () => {
        if (isStreaming) {
          setCurrentModifiedJson(null)
          setSuggestions([])
          if (view) {
            const origDoc = notesSchema.nodeFromJSON(currentOriginalJson)
            let tr = view.state.tr.replaceWith(0, view.state.doc.content.size, origDoc.content)
            tr = tr
              .setMeta(aiDiffPluginKey, EMPTY_AI_DIFF_PAYLOAD)
              .setMeta('addToHistory', false)
            view.dispatch(tr)
          }
          addLog('✗ Reject all (streaming) — reverted, stream continues')
        } else {
          clearDiff()
          addLog('✗ Reject all — reverted')
        }
      },
    })

    return () => {
      const originalActions = originalStoreActionsRef.current
      if (!originalActions) return
      useAiEditStore.setState({
        acceptAll: originalActions.acceptAll,
        rejectAll: originalActions.rejectAll,
      })
    }
  }, [isStreaming, view, currentOriginalJson, clearDiff, addLog])

  return (
    <div style={{ display: 'flex', gap: 16, width: '100%', maxWidth: 1200, margin: '0 auto' }}>
      {/* Editor pane */}
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{
          position: 'relative',
          border: '1px solid var(--kb-border, #e0e0e0)',
          borderRadius: 12,
          background: 'var(--surface, #fff)',
          overflow: 'hidden',
        }}>
          {/* Editor */}
          <div
            ref={hostRef}
            style={{
              padding: '32px 40px',
              minHeight: 400,
              fontSize: 15,
              lineHeight: 1.7,
            }}
          />

          {/* Floating layer for review bar */}
          <div className="ai-floating-layer">
            <AiDiffReviewBar />
          </div>
        </div>
      </div>

      {/* Debug panel */}
      <div style={{
        width: 300,
        flexShrink: 0,
        display: 'flex',
        flexDirection: 'column',
        gap: 12,
      }}>
        {/* Controls */}
        <div style={{
          padding: 12,
          borderRadius: 10,
          border: '1px solid var(--kb-border, #e0e0e0)',
          background: 'var(--surface-container, #fafafa)',
        }}>
          <div style={{ fontSize: 11, fontWeight: 700, marginBottom: 8, textTransform: 'uppercase', letterSpacing: '0.5px', color: 'var(--on-surface-variant, #666)' }}>
            Controls
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {scenarioDocJsons.map((scenario) => (
              <button key={scenario.label} onClick={() => handleShowDiff(scenario.docJson, scenario.label)} style={btnStyle}>
                {scenario.label}
              </button>
            ))}
            <button onClick={handleSimulateStream} style={btnStyle}>
              Simulate Stream
            </button>
            <button onClick={clearDiff} style={{ ...btnStyle, color: 'rgb(220,38,38)' }}>
              Reset
            </button>
          </div>
        </div>

        {/* State */}
        <div style={{
          padding: 12,
          borderRadius: 10,
          border: '1px solid var(--kb-border, #e0e0e0)',
          background: 'var(--surface-container, #fafafa)',
        }}>
          <div style={{ fontSize: 11, fontWeight: 700, marginBottom: 8, textTransform: 'uppercase', letterSpacing: '0.5px', color: 'var(--on-surface-variant, #666)' }}>
            State
          </div>
          <div style={{ fontSize: 12, lineHeight: 1.6, color: 'var(--on-surface, #333)' }}>
            <div><strong>mode:</strong> {isStreaming ? '🟢 streaming' : currentModifiedJson ? '🔵 reviewing' : '⚪ idle'}</div>
            <div><strong>suggestions:</strong> {suggestions.length}</div>
            {suggestions.map((s) => (
              <div key={s.id} style={{ paddingLeft: 8, fontSize: 11, color: 'var(--on-surface-variant, #888)' }}>
                <div>{s.kind === 'insert' ? '+' : s.kind === 'delete' ? '−' : '~'} {s.id} [{s.from}→{s.to}] original [{s.originalFrom}→{s.originalTo}]</div>
                <div style={{ opacity: 0.75 }}>{previewText(s.insertedText || s.deletedText)}</div>
              </div>
            ))}
          </div>
        </div>

        {/* Log */}
        <div style={{
          padding: 12,
          borderRadius: 10,
          border: '1px solid var(--kb-border, #e0e0e0)',
          background: 'var(--surface-container, #fafafa)',
          maxHeight: 240,
          overflow: 'auto',
        }}>
          <div style={{ fontSize: 11, fontWeight: 700, marginBottom: 8, textTransform: 'uppercase', letterSpacing: '0.5px', color: 'var(--on-surface-variant, #666)' }}>
            Log
          </div>
          <div style={{ fontSize: 11, lineHeight: 1.5, fontFamily: 'monospace', color: 'var(--on-surface-variant, #666)' }}>
            {log.length === 0 && <div style={{ opacity: 0.5 }}>No events yet</div>}
            {log.map((entry, i) => (
              <div key={i}>{entry}</div>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}

const btnStyle: React.CSSProperties = {
  padding: '6px 10px',
  borderRadius: 8,
  border: '1px solid var(--kb-border, #ddd)',
  background: 'var(--surface, #fff)',
  color: 'var(--on-surface, #333)',
  fontSize: 12,
  fontWeight: 600,
  cursor: 'pointer',
  textAlign: 'left',
}

export const DiffDebugger = () => <AiEditDiffDebugger />
