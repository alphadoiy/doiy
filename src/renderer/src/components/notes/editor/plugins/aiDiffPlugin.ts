import { Plugin, PluginKey } from 'prosemirror-state'
import { Decoration, DecorationSet } from 'prosemirror-view'
import { DOMSerializer, Fragment } from 'prosemirror-model'
import { mapAiSuggestions } from '../aiSuggestions'
import type { AiSuggestion } from '../../../../store/useAiEditStore'
import { notesSchema } from '@/shared/editor/config'

export interface AiDiffSyncPayload {
  suggestions: AiSuggestion[]
  isReviewing: boolean
  canResolve: boolean
}

interface AiDiffPluginState {
  payload: AiDiffSyncPayload
  decorations: DecorationSet
}

export const aiDiffPluginKey = new PluginKey<AiDiffPluginState>('ai-suggestions')

export type AiSuggestionActionDetail = {
  id: string
  action: 'accept' | 'reject'
}

export const AI_SUGGESTION_ACTION_EVENT = 'ai-suggestion-action'
export const EMPTY_AI_DIFF_PAYLOAD: AiDiffSyncPayload = { suggestions: [], isReviewing: false, canResolve: false }

function needsBlockRendering(deletedSlice: unknown[]): boolean {
  if (deletedSlice.length > 1) {
    return deletedSlice.some((n) => {
      const type = (n as { type?: string }).type
      return type !== 'text' && type !== 'hard_break'
    })
  }
  if (deletedSlice.length === 0) return false
  const nodeType = (deletedSlice[0] as { type?: string }).type
  if (nodeType === 'paragraph' || nodeType === 'text' || nodeType === 'hard_break') return false
  return true
}

function createDeletionWidget(text: string, deletedSlice?: unknown): HTMLElement {
  if (Array.isArray(deletedSlice) && deletedSlice.length > 0 && needsBlockRendering(deletedSlice)) {
    try {
      const wrapper = document.createElement('div')
      wrapper.className = 'ai-diff-delete ai-diff-delete--block'
      const fragment = Fragment.fromJSON(notesSchema, deletedSlice)
      const rendered = DOMSerializer.fromSchema(notesSchema).serializeFragment(fragment)
      wrapper.appendChild(rendered)
      if (wrapper.childNodes.length > 0) return wrapper
    } catch {
      // Fall back to text rendering when the deleted JSON no longer matches the schema.
    }
  }

  const span = document.createElement('span')
  span.className = 'ai-diff-delete'
  span.textContent = text
  if (text.includes('\n') || text.length > 120) {
    span.classList.add('ai-diff-delete--multiline')
  }
  return span
}

function createActionWidget(suggestionId: string): HTMLElement {
  const wrapper = document.createElement('span')
  wrapper.className = 'ai-suggestion-actions'
  wrapper.dataset.aiSuggestionId = suggestionId

  const accept = document.createElement('button')
  accept.type = 'button'
  accept.className = 'ai-suggestion-action ai-suggestion-action--accept'
  accept.title = '接受此处'
  accept.textContent = '✓'
  accept.dataset.aiSuggestionAction = 'accept'

  const reject = document.createElement('button')
  reject.type = 'button'
  reject.className = 'ai-suggestion-action ai-suggestion-action--reject'
  reject.title = '拒绝此处'
  reject.textContent = '×'
  reject.dataset.aiSuggestionAction = 'reject'

  wrapper.addEventListener('click', (event) => {
    const target = event.target
    if (!(target instanceof HTMLElement)) return

    const button = target.closest('[data-ai-suggestion-action]') as HTMLButtonElement | null
    const action = button?.dataset.aiSuggestionAction
    if (action !== 'accept' && action !== 'reject') return

    event.preventDefault()
    event.stopPropagation()
    wrapper.dispatchEvent(new CustomEvent<AiSuggestionActionDetail>(AI_SUGGESTION_ACTION_EVENT, {
      bubbles: true,
      detail: { id: suggestionId, action },
    }))
  })

  wrapper.append(accept, reject)
  return wrapper
}

function buildDecorations(
  doc: import('prosemirror-model').Node,
  payload: AiDiffSyncPayload,
): DecorationSet {
  if (!payload.isReviewing || payload.suggestions.length === 0) {
    return DecorationSet.empty
  }

  const decorations: Decoration[] = []

  for (const suggestion of payload.suggestions) {
    if (suggestion.from < 0 || suggestion.to < suggestion.from || suggestion.to > doc.content.size) continue

    if ((suggestion.kind === 'insert' || suggestion.kind === 'replace') && suggestion.from < suggestion.to) {
      decorations.push(
        Decoration.inline(suggestion.from, suggestion.to, { class: 'ai-diff-insert', 'data-ai-suggestion-id': suggestion.id }),
      )
    }

    const hasDeletedSlice = Array.isArray(suggestion.deletedSlice) && suggestion.deletedSlice.length > 0
    if ((suggestion.kind === 'delete' || suggestion.kind === 'replace') && (suggestion.deletedText || hasDeletedSlice)) {
      decorations.push(
        Decoration.widget(suggestion.from, () => createDeletionWidget(suggestion.deletedText, suggestion.deletedSlice), {
          side: -1,
          key: `${suggestion.id}-delete`,
        }),
      )
    }

    if (payload.canResolve) {
      decorations.push(
        Decoration.widget(suggestion.to, () => createActionWidget(suggestion.id), {
          side: 1,
          key: `${suggestion.id}-actions`,
        }),
      )
    }
  }

  return DecorationSet.create(doc, decorations)
}

export function createAiDiffPlugin(): Plugin<AiDiffPluginState> {
  return new Plugin<AiDiffPluginState>({
    key: aiDiffPluginKey,
    state: {
      init(_config, state) {
        return {
          payload: EMPTY_AI_DIFF_PAYLOAD,
          decorations: DecorationSet.empty,
        }
      },
      apply(tr, prev, _oldState, newState) {
        const meta = tr.getMeta(aiDiffPluginKey) as AiDiffSyncPayload | undefined
        const payloadChanged = meta !== undefined
        const payload = payloadChanged
          ? meta
          : tr.docChanged
            ? {
              ...prev.payload,
              suggestions: mapAiSuggestions(prev.payload.suggestions, tr.mapping),
            }
            : prev.payload

        if (!payloadChanged && !tr.docChanged) return prev

        if (payloadChanged || tr.docChanged) {
          return {
            payload,
            decorations: buildDecorations(newState.doc, payload),
          }
        }

        return prev
      },
    },
    props: {
      decorations(state) {
        return aiDiffPluginKey.getState(state)?.decorations ?? DecorationSet.empty
      },
    },
  })
}
