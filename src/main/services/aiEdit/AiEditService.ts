import type { App } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import type { Message, UserMessage as PiUserMessage } from '@earendil-works/pi-ai'
import { Agent } from '@earendil-works/pi-agent-core'
import type { AgentEvent } from '@earendil-works/pi-agent-core'
import { getLogger } from '../logging/LoggerService'
import { resolveModelConfig } from '../agent/PiModelResolver'
import {
  buildDocEditTools,
  verifyWorkingDocument,
} from '../agent/tools/docEditTools'
import type { DocEditContext, DocVerificationResult } from '../agent/tools/docEditTypes'
import type {
  AiEditPlan,
  AiEditPlanReviewRequest,
  AiEditPlanReviewResponse,
  AiEditRequest,
  AiEditStreamEvent,
  AiEditClarifyRequest,
  AiEditClarifyResponse,
  PlanStep,
  PlanStepStatus,
} from '@/shared/ipc'

const logger = getLogger('ai-edit.service')

const PLAN_MODE_PROMPT = `# Plan Mode
You may create an AiEditPlan when it improves safety or clarity.

Workflow:
1. Call doc_read first.
2. Use doc_outline and doc_inspect to inspect only the structure or region you need.
3. Classify the user's intent: polish, summarize, continue, expand, shorten, translate, restructure, or custom.
4. Resolve the smallest safe scope: selection, paragraph, section, document, or append.
5. For simple, low-risk, local edits, you may skip planning and edit directly.
6. For broad, destructive, ambiguous, or multi-step edits, call clarify and then doc_plan with scope, steps, risks, and verificationChecklist before editing.

Planning rules:
- Prefer the smallest scope that satisfies the user.
- If text is selected, default to editing only the selection.
- If adding content and no position is specified in a non-empty document, ask where to place it.
- Full-document rewrite requires translation or explicit rewrite intent.
- The plan must say what will not be changed.
- Every step must include operation and acceptanceCriteria.
- Set requiresApproval=false for simple, low-risk edits like polishing selected text or appending a requested summary.
- Set requiresApproval=true for broad scope, rewrite, ambiguous placement, multi-step restructuring, or any edit that may remove substantial content.`

const EDIT_MODE_PROMPT = `# Edit Mode
If a plan exists, apply it exactly. If no plan exists, still keep edits minimal and reversible.

Workflow:
1. If plan steps exist, call doc_plan_update(step, "in_progress") before editing that step.
2. Apply the smallest edit that satisfies the step.
3. Prefer doc_locate + doc_patch for all edits. Pass the active step number or step id into doc_patch.
4. Use legacy doc_edit/doc_insert/doc_append only if doc_patch cannot safely express the change.
5. If plan steps exist, call doc_plan_update(step, "completed") after the edit succeeds.
6. If a tool result proves the target is invalid, repair the target once; if still unsafe, stop and explain through the final response.

Editing rules:
- Do not change the plan unless a tool result proves the target is invalid.
- Preserve Markdown structure unless the plan says otherwise.
- Do not add explanatory text to the document.
- Process edits top to bottom to avoid position drift.
- Maximum 5 edit rounds.`

const VERIFY_MODE_PROMPT = `# Verify Mode
After each edit tool call, inspect the returned document before continuing. Call doc_diff and doc_verify before finalizing when edits are non-trivial.

Checks:
- Scope control: only the planned scope changed.
- Instruction satisfaction: the user request and plan criteria are met.
- Meaning preservation: no unintended factual or semantic drift.
- Markdown structure: headings, lists, code blocks, and spacing remain valid.
- Deletion safety: no important content was removed unless planned.

If verification fails, make one focused repair with the appropriate edit tool.`

const TOOL_GUIDE_PROMPT = `# Tool Guide
- doc_read: read the current Markdown with line numbers. Always first.
- doc_outline: inspect heading structure and document stats.
- doc_inspect: inspect a focused line range, heading, or exact text.
- doc_plan: create a structured AiEditPlan when the task is broad/risky/ambiguous/multi-step.
- doc_plan_update: report step progress before and after each edit when plan mode is active.
- clarify: ask the user a short question when intent, position, or format is ambiguous.
- doc_locate: resolve a heading, line, or exact text into a stable range.
- doc_patch: preferred editing tool for replace, insert_before, insert_after, append, and rewrite.
- doc_diff: summarize changes from the original document.
- doc_verify: deterministic safety verification against the accepted plan.
- doc_edit/doc_insert/doc_append: legacy fallback tools.
- doc_rewrite: replace the whole document. Use only for translation or explicit rewrite.

Common commands:
- [润色]: intent polish, smallest local scope, operation replace.
- [总结]: intent summarize, scope append, operation append, preserve existing text.
- [翻译]: intent translate, scope document, operation rewrite, preserve Markdown structure.
- [续写]: intent continue, scope append unless a position is specified.
- [缩写]: intent shorten, operation replace, preserve key information.
- [扩写]: intent expand, operation replace or insert_after, preserve original meaning.`

const SYSTEM_PROMPT_BASE = [
  'You are a document editing assistant inside Doiy. Decide whether Plan Mode is needed based on task risk and complexity.',
  PLAN_MODE_PROMPT,
  EDIT_MODE_PROMPT,
  VERIFY_MODE_PROMPT,
  TOOL_GUIDE_PROMPT,
].join('\n\n')

function buildSystemPrompt(request: AiEditRequest): string {
  let prompt = SYSTEM_PROMPT_BASE
  if (request.selectionMarkdown) {
    prompt += `\n\nThe user has selected the following text. Focus your edits on this portion (no need to clarify position):\n---\n${request.selectionMarkdown}\n---`
  }
  return prompt
}

function buildUserMessage(request: AiEditRequest): string {
  const selection = request.selectionMarkdown
    ? [
        'Selected text:',
        '---',
        request.selectionMarkdown,
        '---',
        request.selectionRange
          ? `Selection range: ${request.selectionRange.from}-${request.selectionRange.to}`
          : 'Selection range: unavailable',
      ].join('\n')
    : 'Selected text: none'

  return [
    `User command: ${request.command}`,
    selection,
    `Document length: ${request.docMarkdown.length} chars`,
    'Remember: call doc_read first. Enter plan mode only when the task is broad, risky, ambiguous, or multi-step.',
  ].join('\n\n')
}

interface PendingClarify {
  questionId: string
  resolve: (response: AiEditClarifyResponse) => void
  reject: (reason: Error) => void
}

interface PendingPlanReview {
  planId: string
  resolve: (response: AiEditPlanReviewResponse) => void
  reject: (reason: Error) => void
}

interface ActiveSession {
  streamId: string
  controller: AbortController
  cancelled: boolean
  pendingClarify: PendingClarify | null
  pendingPlanReview: PendingPlanReview | null
}

type EmitFn = (event: AiEditStreamEvent) => void

let activeSession: ActiveSession | null = null
let appRef: App | null = null

function writeEvalCandidate(
  request: AiEditRequest,
  plan: AiEditPlan | null,
  finalMarkdown: string,
  verification?: DocVerificationResult,
): void {
  try {
    const evalDir = path.resolve(process.cwd(), 'evals/ai-edit/results')
    if (!fs.existsSync(evalDir)) return
    const filePath = path.join(evalDir, 'latest-candidates.json')
    const caseId = `live-${new Date().toISOString().replace(/[:.]/g, '-')}`
    const existing = fs.existsSync(filePath)
      ? JSON.parse(fs.readFileSync(filePath, 'utf8')) as unknown
      : []
    const candidates = Array.isArray(existing) ? existing : []
    candidates.push({
      caseId,
      command: request.command,
      selection: request.selectionMarkdown ? { text: request.selectionMarkdown } : undefined,
      plan: plan ?? undefined,
      editedMarkdown: finalMarkdown,
      verification,
      capturedAt: new Date().toISOString(),
    })
    fs.writeFileSync(filePath, JSON.stringify(candidates.slice(-100), null, 2))
  } catch (error) {
    logger.warn({ error: error instanceof Error ? error.message : String(error) }, 'failed to write ai-edit eval candidate')
  }
}

export function initAiEditService(app: App): void {
  appRef = app
  logger.info({}, 'AiEditService initialized')
}

function emitEvent<K extends AiEditStreamEvent['kind']>(
  emit: EmitFn,
  streamId: string,
  kind: K,
  payload: Extract<AiEditStreamEvent, { kind: K }>['payload'],
): void {
  emit({ streamId, kind, payload } as AiEditStreamEvent)
}

export async function startAiEdit(
  request: AiEditRequest,
  emit: EmitFn,
): Promise<{ streamId: string }> {
  if (!appRef) throw new Error('AiEditService not initialized')
  if (activeSession) {
    logger.info({ prevStreamId: activeSession.streamId }, 'aborting previous session for new request')
    activeSession.controller.abort()
    activeSession.cancelled = true
    if (activeSession.pendingClarify) {
      activeSession.pendingClarify.reject(new Error('Session cancelled'))
      activeSession.pendingClarify = null
    }
    if (activeSession.pendingPlanReview) {
      activeSession.pendingPlanReview.reject(new Error('Session cancelled'))
      activeSession.pendingPlanReview = null
    }
  }

  const streamId = crypto.randomUUID()
  const controller = new AbortController()
  const session: ActiveSession = { streamId, controller, cancelled: false, pendingClarify: null, pendingPlanReview: null }
  activeSession = session

  logger.info({ streamId, command: request.command.slice(0, 100) }, 'ai-edit start')

  runAgentSession(request, session, emit).catch((error) => {
    if (session.cancelled) return
    const message = error instanceof Error ? error.message : String(error)
    if (message.startsWith('AI_EDIT_PLAN_CANCELLED')) {
      logger.info({ streamId }, 'ai-edit plan cancelled by user')
      emitEvent(emit, streamId, 'ai-edit.completed', { finalMarkdown: request.docMarkdown })
      if (activeSession?.streamId === streamId) {
        activeSession = null
      }
      return
    }
    logger.error({ streamId, error: message }, 'ai-edit agent error')
    emitEvent(emit, streamId, 'ai-edit.error', { error: message })
    if (activeSession?.streamId === streamId) {
      activeSession = null
    }
  })

  return { streamId }
}

export function cancelAiEdit(streamId: string): boolean {
  if (!activeSession || activeSession.streamId !== streamId) return false
  activeSession.controller.abort()
  activeSession.cancelled = true
  if (activeSession.pendingClarify) {
    activeSession.pendingClarify.reject(new Error('Cancelled by user'))
    activeSession.pendingClarify = null
  }
  if (activeSession.pendingPlanReview) {
    activeSession.pendingPlanReview.reject(new Error('Cancelled by user'))
    activeSession.pendingPlanReview = null
  }
  activeSession = null
  logger.info({ streamId }, 'ai-edit cancelled')
  return true
}

export function respondClarify(questionId: string, response: AiEditClarifyResponse): boolean {
  if (!activeSession?.pendingClarify) {
    logger.warn({ questionId }, 'respondClarify: no pending clarify or no active session')
    return false
  }
  if (activeSession.pendingClarify.questionId !== questionId) {
    logger.warn({ questionId, pending: activeSession.pendingClarify.questionId }, 'respondClarify: questionId mismatch')
    return false
  }
  logger.info({ questionId, selectedOptionId: response.selectedOptionId, hasCustomInput: !!response.customInput }, 'respondClarify: user response received')
  activeSession.pendingClarify.resolve(response)
  activeSession.pendingClarify = null
  return true
}

export function respondPlanReview(planId: string, response: AiEditPlanReviewResponse): boolean {
  if (!activeSession?.pendingPlanReview) {
    logger.warn({ planId }, 'respondPlanReview: no pending plan review or no active session')
    return false
  }
  if (activeSession.pendingPlanReview.planId !== planId) {
    logger.warn({ planId, pending: activeSession.pendingPlanReview.planId }, 'respondPlanReview: planId mismatch')
    return false
  }
  logger.info({ planId, action: response.action, hasFeedback: !!response.feedback }, 'respondPlanReview: user response received')
  activeSession.pendingPlanReview.resolve(response)
  activeSession.pendingPlanReview = null
  return true
}

async function runAgentSession(
  request: AiEditRequest,
  session: ActiveSession,
  emit: EmitFn,
): Promise<void> {
  const app = appRef!
  const { streamId } = session

  const ctx: DocEditContext = {
    originalMarkdown: request.docMarkdown,
    workingMarkdown: request.docMarkdown,
    editLog: [],
    editOperations: [],
    hasReadDoc: false,
    hasPlan: false,
    hasVerified: false,
    lastVerification: null,
    planIntent: null,
    plan: null,
    planSteps: [],
    editRound: 0,
    userCommand: request.command,
    sessionPreferences: new Map(),
    emitPlanCreated: (plan: AiEditPlan, steps: PlanStep[]) => {
      if (session.cancelled) return
      logger.info({
        streamId,
        intent: plan.intent,
        scope: plan.scope.kind,
        stepCount: steps.length,
        steps: steps.map((s) => `[${s.index}] ${s.target}`),
      }, 'plan.created → renderer')
      emitEvent(emit, streamId, 'ai-edit.plan.created', { plan, steps })
    },
    emitPlanStepUpdate: (stepIndex: number, status: PlanStepStatus) => {
      if (session.cancelled) return
      logger.info({ streamId, stepIndex, status }, 'plan.step_update → renderer')
      emitEvent(emit, streamId, 'ai-edit.plan.step_update', { stepIndex, status })
    },
    emitReviewDraft: (draftMarkdown: string, operations) => {
      if (session.cancelled) return
      logger.debug({ streamId, draftLength: draftMarkdown.length }, 'review.draft → renderer')
      emitEvent(emit, streamId, 'ai-edit.review.draft', { draftMarkdown, operations })
    },
    requestPlanApproval: (req: AiEditPlanReviewRequest): Promise<AiEditPlanReviewResponse> => {
      return new Promise<AiEditPlanReviewResponse>((resolve, reject) => {
        if (session.cancelled) {
          logger.warn({ streamId, planId: req.planId }, 'plan approval rejected: session already cancelled')
          reject(new Error('Session cancelled'))
          return
        }
        logger.info({ streamId, planId: req.planId, intent: req.plan.intent }, 'plan approval requested, waiting for user')

        const onAbort = () => {
          if (session.pendingPlanReview?.planId === req.planId) {
            logger.info({ streamId, planId: req.planId }, 'plan approval aborted')
            session.pendingPlanReview = null
            reject(new Error('Cancelled'))
          }
        }
        session.controller.signal.addEventListener('abort', onAbort, { once: true })

        const wrappedResolve = (response: AiEditPlanReviewResponse) => {
          session.controller.signal.removeEventListener('abort', onAbort)
          resolve(response)
        }
        session.pendingPlanReview = { planId: req.planId, resolve: wrappedResolve, reject }
        emitEvent(emit, streamId, 'ai-edit.plan.review', { reviewRequest: req })
      })
    },
    requestClarification: (req: AiEditClarifyRequest): Promise<AiEditClarifyResponse> => {
      return new Promise<AiEditClarifyResponse>((resolve, reject) => {
        if (session.cancelled) {
          logger.warn({ streamId, questionId: req.questionId }, 'clarification rejected: session already cancelled')
          reject(new Error('Session cancelled'))
          return
        }
        logger.info({ streamId, questionId: req.questionId, question: req.question }, 'clarification requested, waiting for user')

        const onAbort = () => {
          if (session.pendingClarify?.questionId === req.questionId) {
            logger.info({ streamId, questionId: req.questionId }, 'clarification aborted')
            session.pendingClarify = null
            reject(new Error('Cancelled'))
          }
        }
        session.controller.signal.addEventListener('abort', onAbort, { once: true })

        const wrappedResolve = (response: AiEditClarifyResponse) => {
          session.controller.signal.removeEventListener('abort', onAbort)
          resolve(response)
        }
        session.pendingClarify = { questionId: req.questionId, resolve: wrappedResolve, reject }
        emitEvent(emit, streamId, 'ai-edit.clarify', { clarifyRequest: req })
      })
    },
  }

  const tools = buildDocEditTools(ctx)
  const systemPrompt = buildSystemPrompt(request)
  const userContent = buildUserMessage(request)

  const { model, apiKey } = resolveModelConfig(app)

  logger.debug({
    streamId,
    model: model.id,
    toolCount: tools.length,
    docLength: request.docMarkdown.length,
  }, 'ai-edit agent config')

  const piMessages: Message[] = [
    {
      role: 'user',
      content: userContent,
      timestamp: Date.now(),
    } satisfies PiUserMessage,
  ]

  const agent = new Agent({
    initialState: { systemPrompt, model, tools, messages: piMessages },
    convertToLlm: (agentMessages) => {
      return agentMessages.filter(
        (m): m is Message =>
          typeof m === 'object' &&
          m !== null &&
          'role' in m &&
          (m.role === 'user' || m.role === 'assistant' || m.role === 'toolResult'),
      )
    },
    getApiKey: async () => apiKey,
    toolExecution: 'sequential',
  })

  agent.subscribe((event: AgentEvent) => {
    if (session.cancelled) return

    switch (event.type) {
      case 'message_update': {
        const aEvent = event.assistantMessageEvent
        if (aEvent.type === 'text_delta') {
          emitEvent(emit, streamId, 'ai-edit.text_delta', { delta: aEvent.delta })
        } else if (aEvent.type === 'toolcall_start') {
          const partialCall = aEvent.partial.content[aEvent.contentIndex]
          const toolName = partialCall?.type === 'toolCall' ? partialCall.name : 'unknown'
          logger.debug({ streamId, toolName }, 'agent tool call started')
          emitEvent(emit, streamId, 'ai-edit.tool.start', { toolName })
        }
        break
      }
      case 'tool_execution_end': {
        logger.debug({ streamId, toolName: event.toolName }, 'agent tool call completed')
        emitEvent(emit, streamId, 'ai-edit.tool.complete', {
          toolName: event.toolName,
          toolDescription: ctx.editLog[ctx.editLog.length - 1]?.description,
        })
        break
      }
      default:
        break
    }
  })

  let abortHandler: (() => void) | null = null
  if (session.controller.signal) {
    abortHandler = () => agent.abort()
    session.controller.signal.addEventListener('abort', abortHandler, { once: true })
  }

  logger.info({ streamId }, 'agent loop starting')
  const agentStartTime = Date.now()
  try {
    await agent.continue()
    await agent.waitForIdle()
  } finally {
    if (abortHandler) session.controller.signal.removeEventListener('abort', abortHandler)
  }
  const agentElapsed = Date.now() - agentStartTime

  if (session.cancelled) {
    logger.info({ streamId, agentElapsedMs: agentElapsed }, 'agent loop finished but session was cancelled')
    return
  }

  logger.info({
    streamId,
    editCount: ctx.editLog.length,
    finalLength: ctx.workingMarkdown.length,
    agentElapsedMs: agentElapsed,
    toolsUsed: ctx.editLog.map((e) => e.tool),
  }, 'ai-edit completed')

  const finalVerification = verifyWorkingDocument(ctx, 'Service-side final verification before completion.')
  if (finalVerification.warnings.length > 0) {
    logger.warn({
      streamId,
      warnings: finalVerification.warnings,
      diff: finalVerification.diff,
    }, 'ai-edit final verification warnings')
  }
  if (!finalVerification.passed) {
    logger.warn({
      streamId,
      issues: finalVerification.issues,
      diff: finalVerification.diff,
    }, 'ai-edit final verification failed')
    writeEvalCandidate(request, ctx.plan, ctx.workingMarkdown, finalVerification)
    throw new Error(`AI edit verification failed: ${finalVerification.issues.join('; ')}`)
  }

  writeEvalCandidate(request, ctx.plan, ctx.workingMarkdown, finalVerification)

  emitEvent(emit, streamId, 'ai-edit.completed', {
    finalMarkdown: ctx.workingMarkdown,
    operations: ctx.editOperations,
  })

  if (activeSession?.streamId === streamId) {
    activeSession = null
  }
}
