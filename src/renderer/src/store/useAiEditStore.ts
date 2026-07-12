import { create } from 'zustand'
import type { AiEditReviewOperation, AiEditPlan, AiEditPlanReviewRequest, AiEditStreamEvent, AiEditClarifyRequest, PlanStep } from '@/shared/ipc'
import { hasSamePmBlockStructure, notesSchema, pmJsonToMarkdown, plainTextOrMarkdownToPmJson } from '@/shared/editor/config'
import { getLogger } from '../lib/logger'

const logger = getLogger('ai-edit.store')

function parseMarkdownToDocJson(markdown: string): Record<string, unknown> {
  const docJsonString = plainTextOrMarkdownToPmJson(markdown)
  return JSON.parse(docJsonString) as Record<string, unknown>
}

function shouldPreserveBlockStructure(plan: AiEditPlan | null): boolean {
  if (!plan) return false
  if (plan.intent === 'restructure' || plan.intent === 'custom') return false
  if (plan.scope.kind !== 'document') return false
  return plan.steps.some((step) => step.operation === 'rewrite' || step.operation === 'replace')
}

function hasBlockStructureChanged(originalDocJson: Record<string, unknown>, modifiedDocJson: Record<string, unknown>): boolean {
  return !hasSamePmBlockStructure(
    notesSchema.nodeFromJSON(originalDocJson),
    notesSchema.nodeFromJSON(modifiedDocJson),
  )
}

function operationsSignature(operations: AiEditReviewOperation[]): string {
  return JSON.stringify(operations.map((operation) => [
    operation.id,
    operation.operation,
    operation.beforeMarkdown,
    operation.afterMarkdown,
  ]))
}

function areAiSuggestionsEqual(left: AiSuggestion[], right: AiSuggestion[]): boolean {
  if (left === right) return true
  if (left.length !== right.length) return false

  for (let i = 0; i < left.length; i += 1) {
    const a = left[i]
    const b = right[i]
    if (
      a.id !== b.id ||
      a.kind !== b.kind ||
      a.from !== b.from ||
      a.to !== b.to ||
      a.originalFrom !== b.originalFrom ||
      a.originalTo !== b.originalTo ||
      a.insertedText !== b.insertedText ||
      a.deletedText !== b.deletedText ||
      JSON.stringify(a.deletedSlice ?? null) !== JSON.stringify(b.deletedSlice ?? null)
    ) {
      return false
    }
  }

  return true
}

export interface AiSuggestion {
  id: string
  kind: 'insert' | 'delete' | 'replace'
  from: number
  to: number
  originalFrom: number
  originalTo: number
  insertedText: string
  deletedText: string
  deletedSlice?: unknown
}

interface AgentStep {
  toolName: string
  description?: string
  status: 'running' | 'done' | 'error'
}

type AiEditStatus = 'idle' | 'running' | 'reviewing' | 'error'
type AiEditResolution = 'none' | 'accepted' | 'rejected'

interface AiEditState {
  status: AiEditStatus
  resolution: AiEditResolution
  streamId: string | null
  error: string | null
  agentSteps: AgentStep[]
  plan: AiEditPlan | null
  planSteps: PlanStep[]
  originalDocJson: Record<string, unknown> | null
  originalMarkdown: string | null
  mode: 'selection' | 'document'
  selectionRange: { from: number; to: number } | null
  modifiedDocJson: Record<string, unknown> | null
  operations: AiEditReviewOperation[]
  suggestions: AiSuggestion[]
  showBar: boolean
  pendingClarify: AiEditClarifyRequest | null
  pendingPlanReview: AiEditPlanReviewRequest | null
}

interface AiEditActions {
  openBar: () => void
  closeBar: () => void
  startAiEdit: (docJson: Record<string, unknown>, command: string, selectionMarkdown?: string, selectionRange?: { from: number; to: number }) => Promise<void>
  subscribeStreamEvents: () => (() => void)
  handleStreamEvent: (event: AiEditStreamEvent) => void
  setSuggestions: (suggestions: AiSuggestion[]) => void
  respondClarify: (selectedOptionId: string, customInput?: string) => Promise<void>
  respondPlanReview: (action: 'approve' | 'revise' | 'cancel', feedback?: string) => Promise<void>
  acceptAll: () => void
  rejectAll: () => void
  cancel: () => void
  reset: () => void
}

const INITIAL_STATE: AiEditState = {
  status: 'idle',
  resolution: 'none',
  streamId: null,
  error: null,
  agentSteps: [],
  plan: null,
  planSteps: [],
  originalDocJson: null,
  originalMarkdown: null,
  mode: 'document',
  selectionRange: null,
  modifiedDocJson: null,
  operations: [],
  suggestions: [],
  showBar: false,
  pendingClarify: null,
  pendingPlanReview: null,
}

export const useAiEditStore = create<AiEditState & AiEditActions>((set, get) => ({
  ...INITIAL_STATE,

  openBar: () => set({ showBar: true }),

  closeBar: () => {
    const { status } = get()
    if (status === 'running') return
    set({ showBar: false })
  },

  startAiEdit: async (docJson, command, selectionMarkdown, selectionRange) => {
    const docJsonString = JSON.stringify(docJson)
    let docMarkdown: string
    try {
      docMarkdown = pmJsonToMarkdown(docJsonString)
    } catch (e) {
      logger.error({ err: e instanceof Error ? e.message : String(e) }, 'failed to convert doc to markdown')
      set({ status: 'error', error: 'Failed to convert document to markdown' })
      return
    }

    logger.info({
      command: command.slice(0, 80),
      mode: selectionMarkdown ? 'selection' : 'document',
      docLength: docMarkdown.length,
    }, 'startAiEdit initiated')

    set({
      ...INITIAL_STATE,
      status: 'running',
      originalDocJson: docJson,
      originalMarkdown: docMarkdown,
      mode: selectionMarkdown ? 'selection' : 'document',
      selectionRange: selectionRange ?? null,
      showBar: get().showBar,
    })

    try {
      const result = await window.workbench?.startAiEdit({
        command,
        docMarkdown,
        selectionMarkdown,
        selectionRange,
      })

      if (!result?.ok) {
        const msg = result?.error?.message ?? 'Failed to start AI edit'
        logger.warn({ error: msg }, 'startAiEdit failed')
        set({ status: 'error', error: msg })
        return
      }

      set({ streamId: result.data.streamId })
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error)
      logger.error({ err: msg }, 'startAiEdit error')
      set({ status: 'error', error: msg })
    }
  },

  subscribeStreamEvents: () => {
    const api = window.workbench
    if (!api?.onAiEditStreamEvent) return () => {}
    return api.onAiEditStreamEvent((event) => {
      get().handleStreamEvent(event)
    })
  },

  handleStreamEvent: (event) => {
    const { streamId, status } = get()
    if (status !== 'running' || (streamId && event.streamId !== streamId)) return

    if (!streamId && event.streamId) {
      set({ streamId: event.streamId })
    }

    switch (event.kind) {
      case 'ai-edit.tool.start': {
        const toolName = event.payload.toolName
        logger.debug({ toolName }, 'stream: tool.start')
        set((s) => ({
          agentSteps: [
            ...s.agentSteps,
            { toolName, status: 'running' },
          ],
        }))
        break
      }
      case 'ai-edit.tool.complete': {
        set((s) => {
          const steps = [...s.agentSteps]
          let lastRunning = -1
          for (let i = steps.length - 1; i >= 0; i--) {
            if (steps[i].status === 'running') {
              lastRunning = i
              break
            }
          }
          if (lastRunning >= 0) {
            steps[lastRunning] = {
              ...steps[lastRunning],
              status: 'done',
              description: event.payload.toolDescription ?? steps[lastRunning].description,
            }
          }
          return { agentSteps: steps }
        })
        break
      }
      case 'ai-edit.clarify': {
        const { clarifyRequest } = event.payload
        logger.info({
          questionId: clarifyRequest.questionId,
          question: clarifyRequest.question,
        }, 'stream: clarify request received')
        set({ pendingClarify: clarifyRequest })
        break
      }
      case 'ai-edit.plan.review': {
        const { reviewRequest } = event.payload
        logger.info({
          planId: reviewRequest.planId,
          intent: reviewRequest.plan.intent,
          scope: reviewRequest.plan.scope.kind,
        }, 'stream: plan.review request received')
        set({ pendingPlanReview: reviewRequest })
        break
      }
      case 'ai-edit.plan.created': {
        const steps = event.payload.steps
        const plan = event.payload.plan ?? null
        logger.info({
          intent: plan?.intent,
          scope: plan?.scope.kind,
          stepCount: steps.length,
          steps: steps.map((s) => `[${s.index}] ${s.target} (${s.status})`),
        }, 'stream: plan.created received, switching to dynamic progress')
        set({ plan, planSteps: steps })
        break
      }
      case 'ai-edit.plan.step_update': {
        const { stepIndex, status } = event.payload
        logger.info({ stepIndex, status }, 'stream: plan.step_update received')
        set((s) => ({
          planSteps: s.planSteps.map((step) =>
            step.index === stepIndex
              ? { ...step, status }
              : step
          ),
        }))
        break
      }
      case 'ai-edit.completed': {
        const { originalMarkdown } = get()
        const finalMarkdown = event.payload.finalMarkdown
        if (finalMarkdown == null || originalMarkdown == null) {
          logger.error({ hasFinal: finalMarkdown != null, hasOriginal: originalMarkdown != null }, 'ai-edit.completed: missing markdown data')
          set({ status: 'error', error: 'No content returned from AI' })
          return
        }

        if (finalMarkdown === originalMarkdown) {
          logger.info({}, 'AI made no changes')
          const { originalDocJson, modifiedDocJson } = get()
          set({
            ...INITIAL_STATE,
            resolution: modifiedDocJson && originalDocJson ? 'rejected' : 'none',
            originalDocJson,
            showBar: get().showBar,
          })
          return
        }

        try {
          const { originalDocJson, modifiedDocJson: currentModifiedDocJson, plan } = get()
          const modifiedDocJson = parseMarkdownToDocJson(finalMarkdown)
          if (originalDocJson && shouldPreserveBlockStructure(plan) && hasBlockStructureChanged(originalDocJson, modifiedDocJson)) {
            logger.error({}, 'ai-edit.completed: parsed result changed the block structure')
            set({ status: 'error', error: 'AI 返回结果改变了原有 Markdown 块结构，已阻止应用。请重试并要求保留标题、段落、列表等结构。' })
            return
          }

          const nextModifiedDocJsonString = JSON.stringify(modifiedDocJson)
          const currentModifiedDocJsonString = currentModifiedDocJson ? JSON.stringify(currentModifiedDocJson) : null

          set((state) => ({
            status: 'reviewing',
            modifiedDocJson: nextModifiedDocJsonString === currentModifiedDocJsonString
              ? state.modifiedDocJson
              : modifiedDocJson,
            operations: event.payload.operations ?? state.operations,
            pendingClarify: null,
            pendingPlanReview: null,
          }))

          logger.info({}, 'ai-edit review mode')
        } catch (e) {
          logger.error({ err: e instanceof Error ? e.message : String(e) }, 'failed to parse AI result')
          set({ status: 'error', error: 'Failed to parse AI result' })
        }
        break
      }
      case 'ai-edit.text_delta':
        break
      case 'ai-edit.review.draft': {
        const { originalMarkdown, modifiedDocJson: currentModifiedDocJson, operations: currentOperations } = get()
        const draftMarkdown = event.payload.draftMarkdown
        if (draftMarkdown === originalMarkdown) {
          set((state) => {
            if (state.modifiedDocJson == null && state.suggestions.length === 0 && state.operations.length === 0) return state
            return { modifiedDocJson: null, operations: [], suggestions: [] }
          })
          break
        }

        try {
          const { originalDocJson, plan } = get()
          const modifiedDocJson = parseMarkdownToDocJson(draftMarkdown)
          if (originalDocJson && shouldPreserveBlockStructure(plan) && hasBlockStructureChanged(originalDocJson, modifiedDocJson)) {
            logger.warn({}, 'ai-edit.review.draft: parsed draft changed the block structure')
            break
          }

          const nextModifiedDocJsonString = JSON.stringify(modifiedDocJson)
          const currentModifiedDocJsonString = currentModifiedDocJson ? JSON.stringify(currentModifiedDocJson) : null
          const nextOperations = event.payload.operations ?? currentOperations
          if (
            nextModifiedDocJsonString === currentModifiedDocJsonString &&
            operationsSignature(nextOperations) === operationsSignature(currentOperations)
          ) break

          set({
            modifiedDocJson,
            operations: nextOperations,
            pendingClarify: null,
          })
        } catch (e) {
          logger.warn({ err: e instanceof Error ? e.message : String(e) }, 'failed to parse AI draft result')
        }
        break
      }
      case 'ai-edit.error': {
        logger.error({ error: event.payload.error }, 'stream: ai-edit error')
        set({ status: 'error', error: event.payload.error, pendingClarify: null, pendingPlanReview: null, suggestions: [] })
        break
      }
    }
  },

  setSuggestions: (suggestions) => {
    if (areAiSuggestionsEqual(get().suggestions, suggestions)) return
    set({ suggestions })
  },

  respondClarify: async (selectedOptionId, customInput) => {
    const { pendingClarify } = get()
    if (!pendingClarify) return

    logger.info({ questionId: pendingClarify.questionId, selectedOptionId, hasCustomInput: !!customInput }, 'respondClarify sending')
    set({ pendingClarify: null })

    try {
      await window.workbench?.respondAiEditClarify({
        questionId: pendingClarify.questionId,
        selectedOptionId,
        customInput,
      })
    } catch (error) {
      logger.error({ err: error instanceof Error ? error.message : String(error) }, 'respondClarify error')
    }
  },

  respondPlanReview: async (action, feedback) => {
    const { pendingPlanReview } = get()
    if (!pendingPlanReview) return

    logger.info({ planId: pendingPlanReview.planId, action, hasFeedback: !!feedback }, 'respondPlanReview sending')
    set(action === 'revise'
      ? { pendingPlanReview: null, plan: null, planSteps: [] }
      : { pendingPlanReview: null })

    try {
      await window.workbench?.respondAiEditPlanReview({
        planId: pendingPlanReview.planId,
        action,
        feedback,
      })
    } catch (error) {
      logger.error({ err: error instanceof Error ? error.message : String(error) }, 'respondPlanReview error')
    }
  },

  acceptAll: () => {
    const { streamId, status } = get()
    logger.info({ streamId, status }, 'ai-edit accepted')
    set({ ...INITIAL_STATE, resolution: 'accepted', showBar: false })
  },

  rejectAll: () => {
    const { status, originalDocJson } = get()
    logger.info({ status }, 'ai-edit rejected')
    set({ ...INITIAL_STATE, resolution: 'rejected', originalDocJson, showBar: false })
  },

  cancel: () => {
    const { streamId, originalDocJson, modifiedDocJson } = get()
    logger.info({ streamId }, 'ai-edit cancelled by user')
    if (streamId) {
      window.workbench?.cancelAiEdit(streamId)
    }
    if (originalDocJson && modifiedDocJson) {
      set({ ...INITIAL_STATE, resolution: 'rejected', originalDocJson, showBar: get().showBar })
      return
    }
    set({ ...INITIAL_STATE, showBar: get().showBar })
  },

  reset: () => set(INITIAL_STATE),
}))

export const selectAiEditStatus = (s: AiEditState) => s.status
export const selectAiEditAgentSteps = (s: AiEditState) => s.agentSteps
export const selectAiEditPlan = (s: AiEditState) => s.plan
export const selectAiEditSuggestions = (s: AiEditState) => s.suggestions
export const selectAiEditPendingClarify = (s: AiEditState) => s.pendingClarify
export const selectAiEditPendingPlanReview = (s: AiEditState) => s.pendingPlanReview
export const selectAiEditPlanSteps = (s: AiEditState) => s.planSteps
