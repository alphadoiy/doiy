import { create } from 'zustand'
import { diff_match_patch } from 'diff-match-patch'
import type { AiEditStreamEvent, AiEditProgressStage, AiEditClarifyRequest } from '@/shared/ipc'
import { pmJsonToMarkdown, plainTextOrMarkdownToPmJson } from '@/shared/editor/config'
import { getLogger } from '../lib/logger'

const logger = getLogger('ai-edit.store')

export interface DiffHunk {
  id: string
  type: 'insert' | 'delete'
  from: number
  to: number
  text: string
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
  originalDocJson: Record<string, unknown> | null
  originalMarkdown: string | null
  mode: 'selection' | 'document'
  selectionRange: { from: number; to: number } | null
  finalMarkdown: string | null
  modifiedDocJson: Record<string, unknown> | null
  diffHunks: DiffHunk[]
  showBar: boolean
  progressStage: AiEditProgressStage | null
  progressPercent: number
  progressMessage: string | null
  progressCurrentStep: { index: number; total: number; description: string } | null
  pendingClarify: AiEditClarifyRequest | null
}

interface AiEditActions {
  openBar: () => void
  closeBar: () => void
  startAiEdit: (docJson: Record<string, unknown>, command: string, selectionMarkdown?: string, selectionRange?: { from: number; to: number }) => Promise<void>
  handleStreamEvent: (event: AiEditStreamEvent) => void
  respondClarify: (selectedOptionId: string, customInput?: string) => Promise<void>
  acceptAll: () => void
  rejectAll: () => void
  cancel: () => void
  reset: () => void
}

function computeDiffHunks(originalMarkdown: string, finalMarkdown: string): DiffHunk[] {
  const dmp = new diff_match_patch()
  const diffs = dmp.diff_main(originalMarkdown, finalMarkdown)
  dmp.diff_cleanupSemantic(diffs)

  const hunks: DiffHunk[] = []

  let modifiedOffset = 0
  let hunkIdx = 0

  for (const [op, text] of diffs) {
    if (op === 0) {
      modifiedOffset += text.length
    } else if (op === 1) {
      hunks.push({
        id: `hunk-${hunkIdx++}`,
        type: 'insert',
        from: modifiedOffset,
        to: modifiedOffset + text.length,
        text,
      })
      modifiedOffset += text.length
    } else if (op === -1) {
      hunks.push({
        id: `hunk-${hunkIdx++}`,
        type: 'delete',
        from: modifiedOffset,
        to: modifiedOffset,
        text,
      })
    }
  }

  return hunks
}

const INITIAL_STATE: AiEditState = {
  status: 'idle',
  resolution: 'none',
  streamId: null,
  error: null,
  agentSteps: [],
  originalDocJson: null,
  originalMarkdown: null,
  mode: 'document',
  selectionRange: null,
  finalMarkdown: null,
  modifiedDocJson: null,
  diffHunks: [],
  showBar: false,
  progressStage: null,
  progressPercent: 0,
  progressMessage: null,
  progressCurrentStep: null,
  pendingClarify: null,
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
      status: 'running',
      streamId: null,
      error: null,
      agentSteps: [],
      originalDocJson: docJson,
      originalMarkdown: docMarkdown,
      mode: selectionMarkdown ? 'selection' : 'document',
      selectionRange: selectionRange ?? null,
      finalMarkdown: null,
      modifiedDocJson: null,
      diffHunks: [],
      progressStage: null,
      progressPercent: 0,
      progressMessage: null,
      progressCurrentStep: null,
      pendingClarify: null,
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

  handleStreamEvent: (event) => {
    const { streamId, status } = get()
    if (status !== 'running' || (streamId && event.streamId !== streamId)) return

    if (!streamId && event.streamId) {
      set({ streamId: event.streamId })
    }

    switch (event.kind) {
      case 'ai-edit.tool.start': {
        const toolName = event.payload.toolName ?? 'unknown'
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
      case 'ai-edit.progress': {
        logger.debug({
          stage: event.payload.stage,
          progress: event.payload.progress,
          message: event.payload.progressMessage,
        }, 'stream: progress')
        set({
          progressStage: event.payload.stage ?? null,
          progressPercent: event.payload.progress ?? 0,
          progressMessage: event.payload.progressMessage ?? null,
          progressCurrentStep: event.payload.currentStep ?? null,
        })
        break
      }
      case 'ai-edit.clarify': {
        if (event.payload.clarifyRequest) {
          logger.info({
            questionId: event.payload.clarifyRequest.questionId,
            question: event.payload.clarifyRequest.question,
          }, 'stream: clarify request received')
          set({ pendingClarify: event.payload.clarifyRequest })
        }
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
          set({ ...INITIAL_STATE, showBar: get().showBar })
          return
        }

        try {
          const modifiedJsonStr = plainTextOrMarkdownToPmJson(finalMarkdown)
          const modifiedDocJson = JSON.parse(modifiedJsonStr) as Record<string, unknown>
          const hunks = computeDiffHunks(originalMarkdown, finalMarkdown)

          set({
            status: 'reviewing',
            finalMarkdown,
            modifiedDocJson,
            diffHunks: hunks,
            progressStage: null,
            progressPercent: 100,
            progressMessage: null,
            progressCurrentStep: null,
            pendingClarify: null,
          })

          logger.info({ hunkCount: hunks.length }, 'ai-edit review mode')
        } catch (e) {
          logger.error({ err: e instanceof Error ? e.message : String(e) }, 'failed to parse AI result')
          set({ status: 'error', error: 'Failed to parse AI result' })
        }
        break
      }
      case 'ai-edit.error': {
        logger.error({ error: event.payload.error }, 'stream: ai-edit error')
        set({ status: 'error', error: event.payload.error ?? 'AI edit failed', pendingClarify: null })
        break
      }
    }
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

  acceptAll: () => {
    logger.info({}, 'ai-edit accepted')
    set({ ...INITIAL_STATE, resolution: 'accepted', showBar: false })
  },

  rejectAll: () => {
    const { originalDocJson } = get()
    logger.info({}, 'ai-edit rejected')
    set({ ...INITIAL_STATE, resolution: 'rejected', originalDocJson, showBar: false })
  },

  cancel: () => {
    const { streamId } = get()
    logger.info({ streamId }, 'ai-edit cancelled by user')
    if (streamId) {
      window.workbench?.cancelAiEdit(streamId)
    }
    set({ ...INITIAL_STATE, showBar: get().showBar })
  },

  reset: () => set(INITIAL_STATE),
}))

export const selectAiEditStatus = (s: AiEditState) => s.status
export const selectAiEditResolution = (s: AiEditState) => s.resolution
export const selectAiEditShowBar = (s: AiEditState) => s.showBar
export const selectAiEditError = (s: AiEditState) => s.error
export const selectAiEditAgentSteps = (s: AiEditState) => s.agentSteps
export const selectAiEditDiffHunks = (s: AiEditState) => s.diffHunks
export const selectAiEditOriginalDocJson = (s: AiEditState) => s.originalDocJson
export const selectAiEditModifiedDocJson = (s: AiEditState) => s.modifiedDocJson
export const selectAiEditProgressStage = (s: AiEditState) => s.progressStage
export const selectAiEditProgressPercent = (s: AiEditState) => s.progressPercent
export const selectAiEditProgressMessage = (s: AiEditState) => s.progressMessage
export const selectAiEditProgressCurrentStep = (s: AiEditState) => s.progressCurrentStep
export const selectAiEditPendingClarify = (s: AiEditState) => s.pendingClarify
