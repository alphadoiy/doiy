import type { App } from 'electron'
import type { Message, UserMessage as PiUserMessage } from '@mariozechner/pi-ai'
import { Agent } from '@mariozechner/pi-agent-core'
import type { AgentEvent } from '@mariozechner/pi-agent-core'
import { getLogger } from '../logging/LoggerService'
import { resolveModelConfig } from '../agent/PiModelResolver'
import { buildDocEditTools, type DocEditContext } from '../agent/tools/docEditTools'
import type { AiEditRequest, AiEditStreamEvent, AiEditClarifyRequest, AiEditClarifyResponse, PlanStep, PlanStepStatus } from '@/shared/ipc'

const logger = getLogger('ai-edit.service')

const SYSTEM_PROMPT_BASE = `You are a document editing assistant. You MUST follow the mandatory workflow below.

## Mandatory Workflow (strictly in this order)

1. **doc_read** — Read the document first. Never skip this step.
2. **doc_plan** — Classify the user's intent (add/modify/rewrite), analyze the document, and output a structured plan. Never skip this step. Your intent classification determines which tools are available to you.
3. **clarify** (if needed) — Ask the user to disambiguate when the instruction is ambiguous. See "When to Clarify" below.
4. **Edit** — For each step in your plan:
   a. Call doc_plan_update(step: N, status: 'in_progress') BEFORE starting the step.
   b. Execute the edit using doc_edit, doc_insert, doc_append, or doc_rewrite.
   c. Call doc_plan_update(step: N, status: 'completed') AFTER the step succeeds.
   d. If you decide to skip a step, call doc_plan_update(step: N, status: 'skipped').
5. **Verify** — After each edit tool call, the tool returns the updated document. Review it carefully:
   - If the result is correct, proceed to the next step or finish.
   - If something is wrong, call doc_edit again to fix it (max 5 correction rounds total).

## Available Tools

| Tool | Purpose | When to use |
|------|---------|-------------|
| doc_read | Read document with line numbers | ALWAYS first |
| doc_plan | Intent analysis + editing plan | ALWAYS after doc_read, before edits |
| doc_plan_update | Update plan step status | BEFORE and AFTER each edit step (in_progress → completed/skipped) |
| clarify | Ask user a question and wait for answer | When intent, position, or format is ambiguous |
| doc_edit | Search/replace in-place edits | Most changes — targeted fixes, polish, expansion, condensation |
| doc_insert | Insert content at a specific position | When user specifies "after X" or "before Y" or a specific location |
| doc_append | Append content at end | Summaries, continuations, new sections at the end |
| doc_rewrite | ⚠️ Replace entire document | EXTREMELY RARE — only full translations or explicit "重写/rewrite" requests |

## When to Clarify

You MUST call the clarify tool when:
1. **Position ambiguity**: The user wants to add content but did not specify where, and the document is non-empty. Ask where to place it (append / insert at position / replace).
2. **Destructive operation**: The operation would affect >30% of existing content. Confirm the user wants this.
3. **Format ambiguity**: The output format has multiple valid interpretations (e.g. code vs. explanation vs. formula).

Do NOT clarify when:
- The instruction is unambiguous (e.g. "在第 3 节后追加代码").
- The document is empty (default to append).
- A selection is active (edit the selection).
- The user already answered a similar question earlier in this session.

## ⚠️ doc_rewrite Danger Zone

doc_rewrite **destroys all original content**. It is blocked unless ALL conditions are met:
1. The user explicitly used rewrite keywords: 重写, 重做, 从头再来, rewrite, redo, start over
2. Your doc_plan classified intent as "rewrite"
3. doc_edit genuinely cannot achieve the result (>50% of content must change)

**Translation is the one exception** — 翻译/translate is treated as a valid rewrite case.

If the user says "总结", "润色", "续写", "扩写", "缩写" — these are NEVER rewrites. Use doc_edit or doc_append.

## doc_edit Best Practices

- The search string must be an EXACT match of text in the document (copy from doc_read output).
- Include 2-3 surrounding lines for uniqueness (minimum 10 characters).
- If a search fails, the tool returns fuzzy-match suggestions — use them to correct your search.
- If multiple matches exist, the tool rejects the operation — include more context to disambiguate.
- Process edits in logical order (top to bottom) to avoid position drift.

## Rules

1. Do NOT add explanatory text to the document — only edit the document content.
2. Preserve document formatting and structure unless instructed otherwise.
3. Respond in the same language as the document content.
4. Maximum 5 edit rounds. If edits keep failing, simplify your approach.
5. Tool priority: doc_append > doc_insert > doc_edit > doc_rewrite.
6. Keyword mapping: "写/加/新增" → default doc_append; "改" → default doc_edit; "重写/重做" → doc_rewrite only with confirmation.

## Common Commands

- **[润色] Polish/refine**: Improve wording and readability IN-PLACE via doc_edit. Preserve original meaning and structure. Do NOT rewrite the whole document.
- **[总结] Summarize**: APPEND a summary at the END via doc_append. Do NOT modify or delete existing content. Prefix with a heading like "## 总结".
- **[翻译] Translate**: Full replacement via doc_rewrite (the ONLY common valid use of rewrite). Set intent to "rewrite". Preserve all formatting and structure.
- **[续写] Continue writing**: APPEND new content via doc_append. Do NOT modify existing content.
- **[缩写] Shorten**: Condense IN-PLACE via doc_edit. Keep key information.
- **[扩写] Expand**: Elaborate IN-PLACE via doc_edit. Add depth and detail.

If the user's command does not match a known pattern, infer intent and prefer doc_edit over doc_rewrite, appending over replacing.`

function buildSystemPrompt(request: AiEditRequest): string {
  let prompt = SYSTEM_PROMPT_BASE
  if (request.selectionMarkdown) {
    prompt += `\n\nThe user has selected the following text. Focus your edits on this portion (no need to clarify position):\n---\n${request.selectionMarkdown}\n---`
  }
  return prompt
}

function buildUserMessage(request: AiEditRequest): string {
  return request.command
}

interface PendingClarify {
  questionId: string
  resolve: (response: AiEditClarifyResponse) => void
  reject: (reason: Error) => void
}

interface ActiveSession {
  streamId: string
  controller: AbortController
  cancelled: boolean
  pendingClarify: PendingClarify | null
}

type EmitFn = (event: AiEditStreamEvent) => void

let activeSession: ActiveSession | null = null
let appRef: App | null = null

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
  }

  const streamId = crypto.randomUUID()
  const controller = new AbortController()
  const session: ActiveSession = { streamId, controller, cancelled: false, pendingClarify: null }
  activeSession = session

  logger.info({ streamId, command: request.command.slice(0, 100) }, 'ai-edit start')

  runAgentSession(request, session, emit).catch((error) => {
    if (session.cancelled) return
    const message = error instanceof Error ? error.message : String(error)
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

async function runAgentSession(
  request: AiEditRequest,
  session: ActiveSession,
  emit: EmitFn,
): Promise<void> {
  const app = appRef!
  const { streamId } = session

  const ctx: DocEditContext = {
    workingMarkdown: request.docMarkdown,
    editLog: [],
    hasReadDoc: false,
    hasPlan: false,
    planIntent: null,
    planSteps: [],
    editRound: 0,
    userCommand: request.command,
    sessionPreferences: new Map(),
    emitPlanCreated: (steps: PlanStep[]) => {
      if (session.cancelled) return
      logger.info({
        streamId,
        stepCount: steps.length,
        steps: steps.map((s) => `[${s.index}] ${s.target}`),
      }, 'plan.created → renderer')
      emitEvent(emit, streamId, 'ai-edit.plan.created', { steps })
    },
    emitPlanStepUpdate: (stepIndex: number, status: PlanStepStatus) => {
      if (session.cancelled) return
      logger.info({ streamId, stepIndex, status }, 'plan.step_update → renderer')
      emitEvent(emit, streamId, 'ai-edit.plan.step_update', { stepIndex, status })
    },
    emitReviewDraft: (draftMarkdown: string) => {
      if (session.cancelled) return
      logger.debug({ streamId, draftLength: draftMarkdown.length }, 'review.draft → renderer')
      emitEvent(emit, streamId, 'ai-edit.review.draft', { draftMarkdown })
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

  emitEvent(emit, streamId, 'ai-edit.completed', {
    finalMarkdown: ctx.workingMarkdown,
  })

  if (activeSession?.streamId === streamId) {
    activeSession = null
  }
}
