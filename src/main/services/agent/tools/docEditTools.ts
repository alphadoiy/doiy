import { Type } from '@mariozechner/pi-ai'
import type { AgentTool, AgentToolResult } from '@mariozechner/pi-agent-core'
import type {
  AiEditPlan,
  PlanStep,
  PlanStepStatus,
} from '@/shared/ipc'
import { getLogger } from '../../logging/LoggerService'
import type {
  DiffSummary,
  DocEditContext,
  DocVerificationResult,
  LocatedRange,
  PatchAnchor,
  PatchOperation,
} from './docEditTypes'
import { patchMatchesPlanScope } from './docEditPolicy'

const logger = getLogger('ai-edit.tools')

const MAX_EDIT_ROUNDS = 5
const MIN_SEARCH_LENGTH = 10
const REWRITE_CONFIRM_THRESHOLD = 200
const SEARCH_SNIPPET_MAX = 80
const INSPECT_CONTEXT_LINES = 4
const REWRITE_KEYWORDS = ['重写', '重做', '从头再来', '全部替换', 'rewrite', 'redo', 'start over'] as const

function toDisplayText(value: string | null | undefined): string | undefined {
  if (!value) return undefined
  const display = value
    .replace(/(^|\n)\s{0,3}#{1,6}\s+/g, '$1')
    .replace(/\s+#+\s*$/g, '')
    .replace(/\*\*(.*?)\*\*/g, '$1')
    .replace(/__(.*?)__/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()

  return display || undefined
}

function addLineNumbers(text: string): string {
  return text
    .split('\n')
    .map((line, i) => `${i + 1}| ${line}`)
    .join('\n')
}

function getLines(text: string): string[] {
  return text.split('\n')
}

function offsetForLine(text: string, line: number): number {
  const safeLine = Math.max(1, Math.floor(line))
  const lines = getLines(text)
  let offset = 0
  for (let i = 0; i < Math.min(safeLine - 1, lines.length); i += 1) {
    offset += lines[i].length + 1
  }
  return offset
}

function lineForOffset(text: string, offset: number): number {
  return text.slice(0, Math.max(0, offset)).split('\n').length
}

function previewRange(text: string, start: number, end: number): string {
  return text.slice(start, end).slice(0, 300)
}

function parseOutline(text: string): Array<{ level: number; title: string; line: number; anchor: string }> {
  return getLines(text)
    .map((line, index) => {
      const match = /^(#{1,6})\s+(.+?)\s*$/.exec(line)
      if (!match) return null
      const title = match[2].trim()
      return {
        level: match[1].length,
        title,
        line: index + 1,
        anchor: `${match[1]} ${title}`,
      }
    })
    .filter((item): item is { level: number; title: string; line: number; anchor: string } => item !== null)
}

function locateHeadingSection(text: string, heading: string): LocatedRange | null {
  const lines = getLines(text)
  const normalized = heading.replace(/^#{1,6}\s+/, '').trim().toLowerCase()
  let startLine = -1
  let level = 0

  for (let i = 0; i < lines.length; i += 1) {
    const match = /^(#{1,6})\s+(.+?)\s*$/.exec(lines[i])
    if (!match) continue
    const title = match[2].trim().toLowerCase()
    const full = `${match[1]} ${match[2].trim()}`.toLowerCase()
    if (title === normalized || full === heading.trim().toLowerCase()) {
      startLine = i + 1
      level = match[1].length
      break
    }
  }

  if (startLine < 0) return null

  let endLine = lines.length + 1
  for (let i = startLine; i < lines.length; i += 1) {
    const match = /^(#{1,6})\s+/.exec(lines[i])
    if (match && match[1].length <= level) {
      endLine = i + 1
      break
    }
  }

  const start = offsetForLine(text, startLine)
  const end = endLine > lines.length ? text.length : offsetForLine(text, endLine)
  return {
    start,
    end,
    startLine,
    endLine: Math.max(startLine, endLine - 1),
    preview: previewRange(text, start, end),
  }
}

function locateAnchor(text: string, anchor: PatchAnchor): LocatedRange | null {
  if (anchor.type === 'end') {
    const line = getLines(text).length + 1
    return { start: text.length, end: text.length, startLine: line, endLine: line, preview: '' }
  }

  if (anchor.type === 'line' && anchor.line != null) {
    const lines = getLines(text)
    if (anchor.line < 1 || anchor.line > lines.length + 1) return null
    const start = offsetForLine(text, anchor.line)
    const end = anchor.line > lines.length ? start : start + lines[anchor.line - 1].length
    return {
      start,
      end,
      startLine: anchor.line,
      endLine: anchor.line,
      preview: previewRange(text, start, end),
    }
  }

  if (anchor.type === 'heading' && anchor.value) {
    return locateHeadingSection(text, anchor.value)
  }

  if (anchor.value) {
    const resolution = resolveUniqueSubstring(text, anchor.value)
    if (!resolution.ok) return null
    return {
      start: resolution.index,
      end: resolution.index + anchor.value.length,
      startLine: lineForOffset(text, resolution.index),
      endLine: lineForOffset(text, resolution.index + anchor.value.length),
      preview: previewRange(text, resolution.index, resolution.index + anchor.value.length),
    }
  }

  return null
}

function buildDiffSummary(before: string, after: string): DiffSummary {
  const beforeLines = getLines(before)
  const afterLines = getLines(after)
  const beforeSet = new Map<string, number>()
  const afterSet = new Map<string, number>()
  for (const line of beforeLines) beforeSet.set(line, (beforeSet.get(line) ?? 0) + 1)
  for (const line of afterLines) afterSet.set(line, (afterSet.get(line) ?? 0) + 1)

  let removedLines = 0
  for (const [line, count] of beforeSet) {
    removedLines += Math.max(0, count - (afterSet.get(line) ?? 0))
  }

  let addedLines = 0
  for (const [line, count] of afterSet) {
    addedLines += Math.max(0, count - (beforeSet.get(line) ?? 0))
  }

  return {
    addedLines,
    removedLines,
    changed: before !== after,
    beforeLineCount: beforeLines.length,
    afterLineCount: afterLines.length,
  }
}

function findFuzzyMatches(haystack: string, needle: string, maxResults = 3): string[] {
  const needleWords = needle.toLowerCase().split(/\s+/).filter(Boolean)
  if (needleWords.length === 0) return []

  const lines = haystack.split('\n')
  const scored: Array<{ text: string; lineStart: number; score: number }> = []

  const windowSize = needle.split('\n').length
  for (let i = 0; i <= lines.length - windowSize; i++) {
    const window = lines.slice(i, i + windowSize).join('\n')
    const windowLower = window.toLowerCase()
    let matchCount = 0
    for (const w of needleWords) {
      if (windowLower.includes(w)) matchCount++
    }
    const score = matchCount / needleWords.length
    if (score >= 0.4) {
      scored.push({ text: window, lineStart: i + 1, score })
    }
  }

  scored.sort((a, b) => b.score - a.score)
  return scored
    .slice(0, maxResults)
    .map((m) => `[Line ${m.lineStart}, ${Math.round(m.score * 100)}% match]:\n${m.text}`)
}

function toolResult<T>(text: string, details: T): AgentToolResult<T> {
  return { content: [{ type: 'text', text }], details }
}

function truncateSearch(s: string): string {
  return s.length > SEARCH_SNIPPET_MAX ? s.slice(0, SEARCH_SNIPPET_MAX) + '…' : s
}

type SearchResolution =
  | { ok: true; index: number }
  | { ok: false; error: 'too_short'; message: string }
  | { ok: false; error: 'not_found'; message: string; suggestions?: string[] }
  | { ok: false; error: 'ambiguous'; message: string }

function resolveUniqueSubstring(haystack: string, needle: string): SearchResolution {
  if (needle.length < MIN_SEARCH_LENGTH) {
    return {
      ok: false,
      error: 'too_short',
      message: `Search string too short (${needle.length} chars, minimum ${MIN_SEARCH_LENGTH}). Include more surrounding context.`,
    }
  }
  const idx = haystack.indexOf(needle)
  if (idx === -1) {
    const suggestions = findFuzzyMatches(haystack, needle)
    return {
      ok: false,
      error: 'not_found',
      message: suggestions.length > 0
        ? 'Exact match not found. Did you mean one of these similar passages? Copy the exact text from below.'
        : 'Exact match not found and no similar text detected. Call doc_read to re-examine the document.',
      suggestions: suggestions.length > 0 ? suggestions : undefined,
    }
  }
  const secondIdx = haystack.indexOf(needle, idx + 1)
  if (secondIdx !== -1) {
    const line1 = haystack.slice(0, idx).split('\n').length
    const line2 = haystack.slice(0, secondIdx).split('\n').length
    return {
      ok: false,
      error: 'ambiguous',
      message: `Ambiguous: found at lines ${line1} and ${line2}. Include more surrounding context to make the match unique.`,
    }
  }
  return { ok: true, index: idx }
}

function hasRewriteKeyword(command: string): boolean {
  const lower = command.toLowerCase()
  return REWRITE_KEYWORDS.some((kw) => lower.includes(kw))
}

function isTranslationCommand(command: string): boolean {
  const lower = command.toLowerCase()
  return lower.includes('翻译') || lower.includes('translate') || lower.includes('translation')
}

function planAllowsRewrite(ctx: DocEditContext): boolean {
  return ctx.plan?.steps.some((step) => step.operation === 'rewrite') === true
}

function requireRead(ctx: DocEditContext, toolName: string): AgentToolResult<unknown> | null {
  if (!ctx.hasReadDoc) {
    logger.warn({ tool: toolName }, 'tool blocked: doc_read not called')
    return toolResult(
      'ERROR: You must call doc_read first to understand the document before editing. Call doc_read now.',
      { error: 'doc_read_required' },
    )
  }
  return null
}

function getActivePlanStep(ctx: DocEditContext): PlanStep | null {
  return ctx.planSteps.find((step) => step.status === 'in_progress') ?? null
}

function requireActivePlanOperation(
  ctx: DocEditContext,
  toolName: string,
  allowedOperations: PatchOperation[],
): AgentToolResult<unknown> | null {
  if (!ctx.hasPlan) return null

  const activeStep = getActivePlanStep(ctx)
  if (!activeStep) {
    logger.warn({ tool: toolName }, 'tool blocked: no in_progress plan step')
    return toolResult(
      `BLOCKED: ${toolName} requires an active plan step. Call doc_plan_update(step, "in_progress") before editing.`,
      { error: 'active_step_required', allowedOperations },
    )
  }

  if (!activeStep.operation || !allowedOperations.includes(activeStep.operation as PatchOperation)) {
    logger.warn({
      tool: toolName,
      step: activeStep.index,
      operation: activeStep.operation,
      allowedOperations,
    }, 'tool blocked: active step operation mismatch')
    return toolResult(
      `BLOCKED: active plan step ${activeStep.index} expects operation "${activeStep.operation ?? 'unknown'}", ` +
      `but ${toolName} can only perform ${allowedOperations.join(' or ')}. Complete or skip the current step, then activate the correct step.`,
      {
        error: 'active_step_operation_mismatch',
        step: activeStep.index,
        stepId: activeStep.id,
        expectedOperation: activeStep.operation,
        allowedOperations,
      },
    )
  }

  return null
}

function resolvePatchPlanGuard(
  ctx: DocEditContext,
  params: { operation: PatchOperation; step?: number; stepId?: string },
): AgentToolResult<unknown> | null {
  if (!ctx.hasPlan) {
    if (params.step != null || params.stepId) {
      return toolResult(
        'BLOCKED: step/stepId was provided but no plan is active. Call doc_plan first or remove step references.',
        { error: 'plan_not_active' },
      )
    }
    return null
  }

  let step = params.step != null
    ? ctx.planSteps.find((candidate) => candidate.index === params.step)
    : null

  if (params.step != null && !step) {
    return toolResult(
      `BLOCKED: plan step ${params.step} does not exist. Use one of: ${ctx.planSteps.map((candidate) => candidate.index).join(', ')}.`,
      { error: 'invalid_step', step: params.step, validSteps: ctx.planSteps.map((candidate) => candidate.index) },
    )
  }

  if (!step && params.stepId) {
    step = ctx.planSteps.find((candidate) => candidate.id === params.stepId) ?? null
  }

  if (params.stepId && !step) {
    return toolResult(
      `BLOCKED: plan step id "${params.stepId}" does not exist.`,
      { error: 'invalid_step_id', stepId: params.stepId, validStepIds: ctx.planSteps.map((candidate) => candidate.id).filter(Boolean) },
    )
  }

  if (step && step.status !== 'in_progress') {
    return toolResult(
      `BLOCKED: plan step ${step.index} is "${step.status}", not "in_progress". Call doc_plan_update(${step.index}, "in_progress") first.`,
      { error: 'step_not_in_progress', step: step.index, stepId: step.id, status: step.status },
    )
  }

  if (!step) {
    const activeGuard = requireActivePlanOperation(ctx, 'doc_patch', [params.operation])
    if (activeGuard) return activeGuard
    step = getActivePlanStep(ctx)
  }

  if (!step?.operation || step.operation !== params.operation) {
    return toolResult(
      `BLOCKED: patch operation "${params.operation}" does not match plan step ${step?.index ?? 'unknown'} operation "${step?.operation ?? 'unknown'}".`,
      {
        error: 'patch_operation_step_mismatch',
        operation: params.operation,
        step: step?.index,
        stepId: step?.id,
        expectedOperation: step?.operation,
      },
    )
  }

  return null
}

function isNearRange(index: number, range: LocatedRange, tolerance = 500): boolean {
  return index >= Math.max(0, range.start - tolerance) && index <= range.end + tolerance
}

function locateExpectedTextNearAnchor(text: string, expectedText: string, range: LocatedRange): LocatedRange | null {
  const firstIndex = text.indexOf(expectedText)
  if (firstIndex < 0) return null

  let candidateIndex = firstIndex
  while (candidateIndex >= 0) {
    if (isNearRange(candidateIndex, range)) {
      return {
        start: candidateIndex,
        end: candidateIndex + expectedText.length,
        startLine: lineForOffset(text, candidateIndex),
        endLine: lineForOffset(text, candidateIndex + expectedText.length),
        preview: previewRange(text, candidateIndex, candidateIndex + expectedText.length),
      }
    }
    candidateIndex = text.indexOf(expectedText, candidateIndex + 1)
  }

  return null
}

function requirePatchWithinPlanScope(
  ctx: DocEditContext,
  params: { operation: PatchOperation; anchor: PatchAnchor; expectedOldText?: string },
  located: LocatedRange | null,
): AgentToolResult<unknown> | null {
  const scope = ctx.plan?.scope
  if (!scope) return null

  const candidateText = [
    params.expectedOldText,
    params.anchor.value,
    located?.preview,
  ].filter((value): value is string => typeof value === 'string' && value.trim().length > 0)

  if (patchMatchesPlanScope(scope, params.operation, candidateText)) return null

  return toolResult(
    `BLOCKED: patch target does not match the accepted ${scope.kind} scope anchor. Re-locate the planned target before editing.`,
    {
      error: 'patch_outside_plan_scope',
      scope: scope.kind,
      scopeAnchor: scope.anchor,
      anchor: params.anchor,
      targetPreview: located?.preview,
    },
  )
}

export function verifyWorkingDocument(ctx: DocEditContext, notes?: string): DocVerificationResult {
  const issues: string[] = []
  const warnings: string[] = []
  const diff = buildDiffSummary(ctx.originalMarkdown, ctx.workingMarkdown)

  if (!ctx.hasPlan || !ctx.plan) {
    warnings.push('No plan was used; verification falls back to generic safety checks.')
  }

  if (ctx.plan?.steps.length && !diff.changed) {
    issues.push('Document did not change.')
  }

  const unfinishedSteps = ctx.planSteps.filter((step) => step.status === 'pending' || step.status === 'in_progress')
  if (unfinishedSteps.length > 0) {
    warnings.push(`Plan has unfinished steps: ${unfinishedSteps.map((step) => `step ${step.index} (${step.status})`).join(', ')}`)
  }

  const hasRewrite = ctx.plan?.steps.some((step) => step.operation === 'rewrite') === true
  if (!hasRewrite && diff.removedLines > Math.max(8, diff.beforeLineCount * 0.35)) {
    issues.push('Large deletion detected outside a rewrite plan.')
  }

  if (ctx.plan?.scope.kind === 'append' && diff.removedLines > 0) {
    issues.push('Append-scoped plan removed existing lines.')
  }

  const headingBefore = parseOutline(ctx.originalMarkdown).map((h) => h.anchor)
  const headingAfter = parseOutline(ctx.workingMarkdown).map((h) => h.anchor)
  if (!hasRewrite) {
    const missingHeadings = headingBefore.filter((heading) => !headingAfter.includes(heading))
    if (missingHeadings.length > 0) {
      issues.push(`Headings removed unexpectedly: ${missingHeadings.slice(0, 3).join(', ')}`)
    }
  }

  const result = {
    passed: issues.length === 0,
    issues,
    warnings,
    diff,
    checklist: ctx.plan?.verificationChecklist ?? [],
    notes,
  }
  ctx.hasVerified = true
  ctx.lastVerification = result
  return result
}

// ─── doc_read ────────────────────────────────────────────────────────────────

export function createDocReadTool(ctx: DocEditContext): AgentTool {
  return {
    name: 'doc_read',
    label: '读取文档',
    description:
      'Read the current document content as markdown with line numbers. You MUST call this as your very first action before any edits.',
    parameters: Type.Object({}),
    execute: async (): Promise<AgentToolResult<unknown>> => {
      ctx.hasReadDoc = true
      const lineCount = ctx.workingMarkdown.split('\n').length
      const charCount = ctx.workingMarkdown.length
      logger.info({ lineCount, charCount }, 'doc_read executed')
      const numbered = addLineNumbers(ctx.workingMarkdown)
      return toolResult(
        `Document (${lineCount} lines, ${charCount} chars):\n\n${numbered}`,
        { lineCount, charCount },
      )
    },
  }
}

// ─── doc_outline ─────────────────────────────────────────────────────────────

export function createDocOutlineTool(ctx: DocEditContext): AgentTool {
  return {
    name: 'doc_outline',
    label: '文档大纲',
    description: 'Inspect the Markdown heading outline and basic document stats. Use during planning before choosing edit scope.',
    parameters: Type.Object({}),
    execute: async (): Promise<AgentToolResult<unknown>> => {
      ctx.hasReadDoc = true
      const outline = parseOutline(ctx.workingMarkdown)
      const lines = getLines(ctx.workingMarkdown)
      const result = {
        lineCount: lines.length,
        charCount: ctx.workingMarkdown.length,
        hasHeadings: outline.length > 0,
        outline,
      }
      return toolResult(
        `Document outline:\n${JSON.stringify(result, null, 2)}`,
        result,
      )
    },
  }
}

// ─── doc_inspect ─────────────────────────────────────────────────────────────

export function createDocInspectTool(ctx: DocEditContext): AgentTool {
  return {
    name: 'doc_inspect',
    label: '检查片段',
    description: 'Inspect a targeted part of the document by line range, heading, or exact text. Prefer this over reading the whole document repeatedly.',
    parameters: Type.Object({
      scope: Type.Union([
        Type.Literal('full'),
        Type.Literal('lines'),
        Type.Literal('heading'),
        Type.Literal('text'),
      ]),
      startLine: Type.Optional(Type.Number({ minimum: 1 })),
      endLine: Type.Optional(Type.Number({ minimum: 1 })),
      query: Type.Optional(Type.String({ description: 'Heading title or exact text to inspect.' })),
      contextLines: Type.Optional(Type.Number({ minimum: 0, maximum: 12 })),
    }),
    execute: async (_toolCallId, rawParams): Promise<AgentToolResult<unknown>> => {
      ctx.hasReadDoc = true
      const params = rawParams as {
        scope: 'full' | 'lines' | 'heading' | 'text'
        startLine?: number
        endLine?: number
        query?: string
        contextLines?: number
      }
      const lines = getLines(ctx.workingMarkdown)
      const contextLines = Math.floor(params.contextLines ?? INSPECT_CONTEXT_LINES)
      let startLine = 1
      let endLine = lines.length

      if (params.scope === 'lines') {
        startLine = Math.max(1, Math.floor(params.startLine ?? 1))
        endLine = Math.min(lines.length, Math.max(startLine, Math.floor(params.endLine ?? startLine)))
      } else if (params.scope === 'heading' && params.query) {
        const located = locateHeadingSection(ctx.workingMarkdown, params.query)
        if (!located) {
          return toolResult(`Heading not found: ${params.query}`, { error: 'heading_not_found' })
        }
        startLine = located.startLine
        endLine = located.endLine
      } else if (params.scope === 'text' && params.query) {
        const located = locateAnchor(ctx.workingMarkdown, { type: 'text', value: params.query })
        if (!located) {
          return toolResult(`Text not found or ambiguous: ${params.query}`, { error: 'text_not_found_or_ambiguous' })
        }
        startLine = Math.max(1, located.startLine - contextLines)
        endLine = Math.min(lines.length, located.endLine + contextLines)
      }

      const content = lines.slice(startLine - 1, endLine).join('\n')
      const numbered = addLineNumbers(content)
      const result = { scope: params.scope, startLine, endLine, lineCount: endLine - startLine + 1, content }
      return toolResult(
        `Inspection (${startLine}-${endLine}):\n\n${numbered}`,
        result,
      )
    },
  }
}

// ─── doc_plan ────────────────────────────────────────────────────────────────

export function createDocPlanTool(ctx: DocEditContext): AgentTool {
  return {
    name: 'doc_plan',
    label: '编辑计划',
    description: `Create a reviewable AiEditPlan before making complex edits. Use this for broad, risky, ambiguous, or multi-step tasks.

The plan must separate exploration facts from editing decisions. It must say:
1. What the user wants.
2. The smallest safe scope for the edit.
3. Which operation each step will use.
4. What will not be changed.
5. How the result should be verified.

Default bias: conservative, local edits. If text is selected, default to selection scope. Full-document rewrite is only valid for translation or explicit rewrite requests.`,
    parameters: Type.Object({
      intent: Type.Union([
        Type.Literal('polish'),
        Type.Literal('summarize'),
        Type.Literal('continue'),
        Type.Literal('expand'),
        Type.Literal('shorten'),
        Type.Literal('translate'),
        Type.Literal('restructure'),
        Type.Literal('custom'),
      ], { description: 'Classify the user request. Use custom only when no specific category fits.' }),
      scope: Type.Object({
        kind: Type.Union([
          Type.Literal('selection'),
          Type.Literal('paragraph'),
          Type.Literal('section'),
          Type.Literal('document'),
          Type.Literal('append'),
        ], { description: 'Smallest safe edit scope.' }),
        anchor: Type.Optional(Type.String({ description: 'Exact selected text, heading, paragraph preview, or target anchor.' })),
        reason: Type.String({ description: 'Why this scope is appropriate and what will not be touched.' }),
      }),
      userGoal: Type.String({ description: 'Concise restatement of the user goal.' }),
      assumptions: Type.Array(Type.String({ description: 'Assumptions made by the planner. Use an empty array if none.' })),
      requiresApproval: Type.Boolean({
        description: 'Whether this plan should pause for user approval before editing. Use false for simple, local, low-risk edits. Use true for destructive, broad, ambiguous, or multi-step edits.',
      }),
      approvalReason: Type.Optional(Type.String({ description: 'Why approval is needed, or why the plan can run directly.' })),
      clarificationNeeded: Type.Boolean({ description: 'Whether the edit should pause to ask the user before changing the document.' }),
      clarificationQuestion: Type.Optional(Type.String({ description: 'Question to ask if clarificationNeeded is true.' })),
      steps: Type.Array(
        Type.Object({
          id: Type.String({ description: 'Stable step id, e.g. "step-1".' }),
          title: Type.String({ description: 'Short user-visible title.' }),
          target: Type.String({ description: 'Where this step applies.' }),
          operation: Type.Union([
            Type.Literal('replace'),
            Type.Literal('insert_after'),
            Type.Literal('insert_before'),
            Type.Literal('append'),
            Type.Literal('rewrite'),
          ], { description: 'Planned edit operation.' }),
          expectedChange: Type.String({ description: 'What should change in this step.' }),
          acceptanceCriteria: Type.Array(Type.String({ description: 'Concrete checks for this step.' })),
        }),
      ),
      risks: Type.Array(Type.String({ description: 'Potential issues or data loss risks. Use an empty array if none.' })),
      verificationChecklist: Type.Array(Type.String({ description: 'Checks to perform after editing.' })),
    }),
    execute: async (_toolCallId, rawParams): Promise<AgentToolResult<unknown>> => {
      const params = rawParams as AiEditPlan
      const plan = params

      logger.info({
        intent: plan.intent,
        scope: plan.scope,
        clarificationNeeded: plan.clarificationNeeded,
        stepCount: plan.steps.length,
        risks: plan.risks,
        checklist: plan.verificationChecklist,
        steps: plan.steps.map((s) => ({ id: s.id, target: s.target, operation: s.operation })),
      }, 'doc_plan model output')

      const hasRewriteOperation = plan.steps.some((step) => step.operation === 'rewrite')
      if (hasRewriteOperation && !isTranslationCommand(ctx.userCommand) && !hasRewriteKeyword(ctx.userCommand)) {
        logger.warn({ command: ctx.userCommand.slice(0, 80) }, 'doc_plan rejected: rewrite intent without keyword in user command')
        return toolResult(
          'PLAN REJECTED: You planned a rewrite operation but the user\'s command does not contain rewrite keywords ' +
          `(${REWRITE_KEYWORDS.join(', ')}). Re-classify the intent as "add" or "modify" and call doc_plan again.`,
          { error: 'rewrite_keyword_missing', checkedKeywords: REWRITE_KEYWORDS },
        )
      }

      if (plan.steps.length === 0) {
        logger.warn({}, 'doc_plan rejected: empty plan')
        return toolResult(
          'PLAN REJECTED: Your plan has no steps. Provide at least one executable step, then call doc_plan again.',
          { error: 'empty_plan' },
        )
      }

      const missingAcceptance = plan.steps.filter((step) => step.acceptanceCriteria.length === 0)
      if (missingAcceptance.length > 0) {
        logger.warn({ missing: missingAcceptance.map((step) => step.id) }, 'doc_plan rejected: missing acceptance criteria')
        return toolResult(
          `PLAN REJECTED: Every step must include acceptanceCriteria. Missing: ${missingAcceptance.map((step) => step.id).join(', ')}.`,
          { error: 'missing_acceptance_criteria', missing: missingAcceptance.map((step) => step.id) },
        )
      }

      if (plan.verificationChecklist.length === 0) {
        logger.warn({}, 'doc_plan rejected: empty verification checklist')
        return toolResult(
          'PLAN REJECTED: verificationChecklist cannot be empty. Add concrete checks, then call doc_plan again.',
          { error: 'empty_verification_checklist' },
        )
      }

      plan.scope.displayText = toDisplayText(plan.scope.anchor) ?? toDisplayText(plan.scope.reason)
      plan.steps = plan.steps.map((step) => ({
        ...step,
        displayText: toDisplayText(step.title) ?? toDisplayText(step.target),
      }))

      ctx.hasPlan = true
      ctx.planIntent = plan.intent
      ctx.plan = plan
      ctx.planSteps = plan.steps.map((s, index) => ({
        index: index + 1,
        id: s.id,
        title: s.title,
        target: s.target,
        displayText: s.displayText,
        rationale: s.expectedChange,
        operation: s.operation,
        expectedChange: s.expectedChange,
        acceptanceCriteria: s.acceptanceCriteria,
        status: 'pending' as PlanStepStatus,
      }))
      ctx.emitPlanCreated(plan, ctx.planSteps)

      ctx.editLog.push({ tool: 'doc_plan', description: `${plan.steps.length}-step plan (intent: ${plan.intent})`, timestamp: Date.now() })
      logger.info({
        stepCount: plan.steps.length,
        intent: plan.intent,
        steps: ctx.planSteps.map((s) => `[${s.index}] ${s.target}`),
      }, 'doc_plan accepted, planSteps emitted to renderer')

      if (plan.requiresApproval) {
        const planId = `plan-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
        logger.info({ planId, intent: plan.intent, scope: plan.scope.kind }, 'doc_plan waiting for user approval')
        const decision = await ctx.requestPlanApproval({ planId, plan })

        if (decision.action === 'cancel') {
          logger.info({ planId }, 'doc_plan cancelled by user')
          throw new Error('AI_EDIT_PLAN_CANCELLED: User cancelled the edit plan.')
        }

        if (decision.action === 'revise') {
          ctx.hasPlan = false
          ctx.planIntent = null
          ctx.plan = null
          ctx.planSteps = []
          logger.info({ planId, hasFeedback: !!decision.feedback }, 'doc_plan revision requested by user')
          return toolResult(
            `PLAN REVISION REQUESTED: The user wants changes before editing. Feedback: ${decision.feedback || '(no feedback provided)'}. Call doc_plan again with a revised plan. Do not edit yet.`,
            { action: 'revise', feedback: decision.feedback },
          )
        }

        ctx.editLog.push({ tool: 'plan_approval', description: 'User approved plan', timestamp: Date.now() })
      }

      let response = `Plan accepted (${plan.steps.length} steps, intent: ${plan.intent}, scope: ${plan.scope.kind}).`
      if (plan.clarificationNeeded) {
        response += ' The plan says clarification is needed. Call clarify before editing.'
      } else if (plan.scope.kind === 'append') {
        response += ' Use doc_append or doc_insert. Do not modify existing text.'
      } else if (!hasRewriteOperation) {
        response += ' Use targeted edits. Do not rewrite the entire document.'
      }
      response += ' Proceed with your edits. Use doc_plan_update to mark each step as in_progress before starting it, and completed after finishing it.'

      return toolResult(response, { stepCount: plan.steps.length, intent: plan.intent, scope: plan.scope })
    },
  }
}

// ─── clarify ─────────────────────────────────────────────────────────────────

export function createClarifyTool(ctx: DocEditContext): AgentTool {
  return {
    name: 'clarify',
    label: '询问用户',
    description: `Ask the user a question to clarify their intent before proceeding. The tool pauses execution and waits for the user's response.

You MUST call this tool when:
1. The user did not specify a position and the document is non-empty (ask where to place new content).
2. The operation would affect >30% of existing content (confirm the destructive action).
3. The output format has multiple valid interpretations (ask which format the user prefers).

Do NOT call this tool when:
- The user's instruction is unambiguous.
- The document is empty (default to append).
- The user already answered a similar question in this session (check session context).

Provide 2-4 clear options. Mark the safest/most conservative option as default.`,
    parameters: Type.Object({
      question: Type.String({ description: 'The question to ask the user, in the same language as the document.' }),
      context: Type.Optional(Type.String({ description: 'Brief explanation of why this question is needed.' })),
      options: Type.Array(
        Type.Object({
          id: Type.String({ description: 'Unique option identifier (e.g. "append", "insert", "replace").' }),
          label: Type.String({ description: 'Short option label shown to the user.' }),
          description: Type.Optional(Type.String({ description: 'Additional detail about what this option does.' })),
          isDefault: Type.Optional(Type.Boolean({ description: 'Whether this is the recommended default option.' })),
        }),
      ),
      allowCustom: Type.Optional(Type.Boolean({ description: 'Whether to allow the user to type a custom answer.' })),
    }),
    execute: async (_toolCallId, rawParams): Promise<AgentToolResult<unknown>> => {
      const params = rawParams as {
        question: string
        context?: string
        options: Array<{ id: string; label: string; description?: string; isDefault?: boolean }>
        allowCustom?: boolean
      }

      logger.debug({ question: params.question, optionCount: params.options.length }, 'clarify tool invoked')

      const preferenceKey = params.options.map((o) => o.id).sort().join('|')
      const cachedChoice = ctx.sessionPreferences.get(preferenceKey)
      if (cachedChoice) {
        const cachedOption = params.options.find((o) => o.id === cachedChoice)
        if (cachedOption) {
          logger.info({ cachedChoice, label: cachedOption.label }, 'clarify resolved from session cache')
          ctx.editLog.push({ tool: 'clarify', description: `Auto-applied previous choice: ${cachedOption.label}`, timestamp: Date.now() })
          return toolResult(
            `Using previous choice from this session: "${cachedOption.label}" (id: ${cachedChoice}). No need to ask the user again.`,
            { selectedOptionId: cachedChoice, fromCache: true },
          )
        }
      }

      const questionId = `clarify-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
      logger.info({ questionId, question: params.question }, 'clarify waiting for user response')

      const response = await ctx.requestClarification({
        questionId,
        question: params.question,
        context: params.context,
        options: params.options,
        allowCustom: params.allowCustom,
      })

      const selectedOption = params.options.find((o) => o.id === response.selectedOptionId)
      const selectionLabel = selectedOption?.label ?? response.selectedOptionId
      logger.info({ questionId, selectedOptionId: response.selectedOptionId, label: selectionLabel, hasCustomInput: !!response.customInput }, 'clarify user responded')

      ctx.sessionPreferences.set(preferenceKey, response.selectedOptionId)

      ctx.editLog.push({ tool: 'clarify', description: `User chose: ${selectionLabel}`, timestamp: Date.now() })

      let resultText = `User selected: "${selectionLabel}" (id: ${response.selectedOptionId}).`
      if (response.customInput) {
        resultText += ` Custom input: "${response.customInput}".`
      }
      resultText += ' Proceed with the chosen option.'

      return toolResult(resultText, { selectedOptionId: response.selectedOptionId, customInput: response.customInput })
    },
  }
}

// ─── plan progress helper ────────────────────────────────────────────────────

const VALID_TRANSITIONS: Record<PlanStepStatus, PlanStepStatus[]> = {
  pending: ['in_progress', 'skipped'],
  in_progress: ['completed', 'skipped'],
  completed: [],
  skipped: [],
}

function planProgressSummary(steps: PlanStep[]): string {
  const completed = steps.filter((s) => s.status === 'completed').length
  const skipped = steps.filter((s) => s.status === 'skipped').length
  const inProgress = steps.find((s) => s.status === 'in_progress')
  const remaining = steps.filter((s) => s.status === 'pending')

  let summary = `[Plan progress: ${completed}/${steps.length} completed`
  if (skipped > 0) summary += `, ${skipped} skipped`
  if (inProgress) summary += `, step ${inProgress.index} in_progress`
  if (remaining.length > 0) {
    const nextSteps = remaining.slice(0, 2).map((s) => `step ${s.index}`).join(', ')
    summary += `, next: ${nextSteps}`
  }
  summary += ']'
  return summary
}

// ─── doc_plan_update ─────────────────────────────────────────────────────────

export function createDocPlanUpdateTool(ctx: DocEditContext): AgentTool {
  return {
    name: 'doc_plan_update',
    label: '更新计划进度',
    description: `Update the status of a step in your editing plan. Call this BEFORE starting a step (set to "in_progress") and AFTER completing it (set to "completed"). If you decide to skip a step, set it to "skipped".

Use this tool only when plan mode is active. The system tracks and displays progress to the user based on your updates.`,
    parameters: Type.Object({
      step: Type.Number({ description: 'Step number (1-based, matching the step number from doc_plan).' }),
      status: Type.Union([
        Type.Literal('in_progress'),
        Type.Literal('completed'),
        Type.Literal('skipped'),
      ], { description: 'The new status for this step.' }),
    }),
    execute: async (_toolCallId, rawParams): Promise<AgentToolResult<unknown>> => {
      const params = rawParams as { step: number; status: PlanStepStatus }

      if (!ctx.hasPlan || ctx.planSteps.length === 0) {
        logger.warn({ step: params.step }, 'doc_plan_update blocked: no plan exists')
        return toolResult(
          'ERROR: No plan exists. You must call doc_plan first before updating plan progress.',
          { error: 'no_plan' },
        )
      }

      const stepEntry = ctx.planSteps.find((s) => s.index === params.step)
      if (!stepEntry) {
        logger.warn({ step: params.step, validSteps: ctx.planSteps.map((s) => s.index) }, 'doc_plan_update rejected: invalid step number')
        return toolResult(
          `ERROR: Step ${params.step} does not exist. Valid steps: ${ctx.planSteps.map((s) => s.index).join(', ')}.`,
          { error: 'invalid_step', validSteps: ctx.planSteps.map((s) => s.index) },
        )
      }

      const allowed = VALID_TRANSITIONS[stepEntry.status]
      if (!allowed.includes(params.status)) {
        logger.warn({ step: params.step, from: stepEntry.status, to: params.status }, 'doc_plan_update rejected: invalid transition')
        return toolResult(
          `ERROR: Cannot transition step ${params.step} from "${stepEntry.status}" to "${params.status}". ` +
          `Valid transitions from "${stepEntry.status}": ${allowed.length > 0 ? allowed.join(', ') : 'none (terminal state)'}.`,
          { error: 'invalid_transition', from: stepEntry.status, to: params.status, allowed },
        )
      }

      stepEntry.status = params.status
      ctx.emitPlanStepUpdate(params.step, params.status)

      logger.info({ step: params.step, status: params.status }, 'doc_plan_update applied')
      ctx.editLog.push({ tool: 'doc_plan_update', description: `step ${params.step} → ${params.status}`, timestamp: Date.now() })

      const summary = planProgressSummary(ctx.planSteps)
      return toolResult(
        `Step ${params.step} updated to "${params.status}". ${summary}`,
        { step: params.step, status: params.status },
      )
    },
  }
}

// ─── doc_edit ────────────────────────────────────────────────────────────────

export function createDocEditTool(ctx: DocEditContext): AgentTool {
  return {
    name: 'doc_edit',
    label: '编辑文档',
    description: `Edit the document by applying search/replace operations. Preferred for targeted, in-place changes.

Requirements:
- search must be an EXACT substring of the current document, including whitespace and newlines.
- search must be at least ${MIN_SEARCH_LENGTH} characters long (include 2-3 surrounding lines for uniqueness).
- If a search fails, the tool returns fuzzy-match suggestions to help you correct it.
- After edits, the tool returns the updated document with line numbers so you can verify.`,
    parameters: Type.Object({
      operations: Type.Array(
        Type.Object({
          search: Type.String({ description: 'Exact text to find. Must be >= 10 chars and unique in the document. Include surrounding context lines for precision.' }),
          replace: Type.String({ description: 'Text to replace it with.' }),
        }),
      ),
      description: Type.Optional(
        Type.String({ description: 'Brief description of what this edit does.' }),
      ),
    }),
    execute: async (_toolCallId, rawParams): Promise<AgentToolResult<unknown>> => {
      const guard = requireRead(ctx, 'doc_edit')
      if (guard) return guard
      const operationGuard = requireActivePlanOperation(ctx, 'doc_edit', ['replace'])
      if (operationGuard) return operationGuard

      const params = rawParams as {
        operations: Array<{ search: string; replace: string }>
        description?: string
      }

      ctx.editRound++
      logger.debug({ round: ctx.editRound, opCount: params.operations.length, description: params.description }, 'doc_edit invoked')
      if (ctx.editRound > MAX_EDIT_ROUNDS) {
        logger.warn({ round: ctx.editRound }, 'doc_edit max rounds exceeded')
        return toolResult(
          `ERROR: Maximum edit rounds (${MAX_EDIT_ROUNDS}) reached. Stop editing and finalize. If your edits keep failing, simplify your approach.`,
          { error: 'max_rounds_exceeded', round: ctx.editRound },
        )
      }

      let applied = 0
      const results: Array<{
        status: 'applied' | 'rejected' | 'not_found'
        search: string
        reason?: string
        suggestions?: string[]
      }> = []

      for (const op of params.operations) {
        if (!op.search) {
          results.push({ status: 'rejected', search: '', reason: 'Empty search string. Provide the exact text to find.' })
          continue
        }

        const resolution = resolveUniqueSubstring(ctx.workingMarkdown, op.search)
        if (!resolution.ok) {
          results.push({
            status: resolution.error === 'not_found' ? 'not_found' : 'rejected',
            search: truncateSearch(op.search),
            reason: resolution.message,
            suggestions: 'suggestions' in resolution ? resolution.suggestions : undefined,
          })
          continue
        }

        const scopeGuard = requirePatchWithinPlanScope(
          ctx,
          { operation: 'replace', anchor: { type: 'text', value: op.search }, expectedOldText: op.search },
          {
            start: resolution.index,
            end: resolution.index + op.search.length,
            startLine: lineForOffset(ctx.workingMarkdown, resolution.index),
            endLine: lineForOffset(ctx.workingMarkdown, resolution.index + op.search.length),
            preview: previewRange(ctx.workingMarkdown, resolution.index, resolution.index + op.search.length),
          },
        )
        if (scopeGuard) {
          const reasonContent = scopeGuard.content[0]
          results.push({
            status: 'rejected',
            search: truncateSearch(op.search),
            reason: reasonContent?.type === 'text' ? reasonContent.text : 'Patch outside plan scope.',
          })
          continue
        }

        ctx.workingMarkdown =
          ctx.workingMarkdown.slice(0, resolution.index) + op.replace + ctx.workingMarkdown.slice(resolution.index + op.search.length)
        applied++
        results.push({ status: 'applied', search: truncateSearch(op.search) })
      }

      ctx.editLog.push({ tool: 'doc_edit', description: params.description, timestamp: Date.now() })

      const failed = results.filter((r) => r.status !== 'applied')
      const lineCount = ctx.workingMarkdown.split('\n').length
      if (applied > 0) {
        ctx.emitReviewDraft(ctx.workingMarkdown)
      }

      if (failed.length > 0) {
        logger.warn({
          round: ctx.editRound,
          applied,
          failed: failed.length,
          failReasons: failed.map((f) => ({ status: f.status, reason: f.reason?.slice(0, 100) })),
        }, 'doc_edit partial failure')
      } else {
        logger.info({ round: ctx.editRound, applied, lineCount }, 'doc_edit all operations applied')
      }

      let responseText = `Edit result: ${applied} applied, ${failed.length} failed.\n`
      if (failed.length > 0) {
        responseText += '\nFailed operations:\n'
        for (const f of failed) {
          responseText += `- [${f.status}] "${f.search}"\n  Reason: ${f.reason}\n`
          if (f.suggestions) {
            responseText += '  Suggestions:\n'
            for (const s of f.suggestions) {
              responseText += `    ${s}\n`
            }
          }
        }
        responseText += '\nAction required: Fix the failed operations using the suggestions above, or call doc_read to re-examine the document.\n'
      }

      if (applied > 0) {
        responseText += `\nUpdated document (${lineCount} lines):\n\n${addLineNumbers(ctx.workingMarkdown)}`
        responseText += '\n\nVerify the changes are correct. If not, call doc_edit again to fix.'
      }

      if (ctx.planSteps.length > 0) {
        responseText += '\n\n' + planProgressSummary(ctx.planSteps)
      }

      return toolResult(responseText, { applied, failed: failed.length, results, lineCount })
    },
  }
}

// ─── doc_locate ──────────────────────────────────────────────────────────────

export function createDocLocateTool(ctx: DocEditContext): AgentTool {
  return {
    name: 'doc_locate',
    label: '定位锚点',
    description: 'Resolve a heading, line, or exact text into a stable editable range. Use before doc_patch when the target may be ambiguous.',
    parameters: Type.Object({
      anchor: Type.Object({
        type: Type.Union([
          Type.Literal('selection'),
          Type.Literal('heading'),
          Type.Literal('paragraph'),
          Type.Literal('text'),
          Type.Literal('line'),
          Type.Literal('end'),
        ]),
        value: Type.Optional(Type.String()),
        line: Type.Optional(Type.Number({ minimum: 1 })),
      }),
    }),
    execute: async (_toolCallId, rawParams): Promise<AgentToolResult<unknown>> => {
      const params = rawParams as { anchor: PatchAnchor }
      const located = locateAnchor(ctx.workingMarkdown, params.anchor)
      if (!located) {
        return toolResult(
          `Anchor not found or ambiguous: ${JSON.stringify(params.anchor)}`,
          { error: 'anchor_not_found_or_ambiguous', anchor: params.anchor },
        )
      }

      return toolResult(
        `Anchor located at lines ${located.startLine}-${located.endLine}:\n${located.preview}`,
        { anchor: params.anchor, range: located },
      )
    },
  }
}

// ─── doc_patch ───────────────────────────────────────────────────────────────

export function createDocPatchTool(ctx: DocEditContext): AgentTool {
  return {
    name: 'doc_patch',
    label: '结构化补丁',
    description: `Apply a guarded structured patch using a stable anchor. Prefer this over doc_edit/doc_insert/doc_append.

Guardrails:
- If a plan is active, operation must match the active in_progress plan step.
- If a plan is active, pass step or stepId when possible so the tool can enforce the exact approved step.
- replace requires expectedOldText unless the anchor itself is the exact text to replace.
- rewrite is only allowed for translation or explicit rewrite plans.`,
    parameters: Type.Object({
      operation: Type.Union([
        Type.Literal('replace'),
        Type.Literal('insert_before'),
        Type.Literal('insert_after'),
        Type.Literal('append'),
        Type.Literal('rewrite'),
      ]),
      anchor: Type.Object({
        type: Type.Union([
          Type.Literal('selection'),
          Type.Literal('heading'),
          Type.Literal('paragraph'),
          Type.Literal('text'),
          Type.Literal('line'),
          Type.Literal('end'),
        ]),
        value: Type.Optional(Type.String()),
        line: Type.Optional(Type.Number({ minimum: 1 })),
      }),
      expectedOldText: Type.Optional(Type.String({ description: 'Expected current content. Required for safe replacement when anchor is not exact text.' })),
      newText: Type.String({ description: 'Markdown text to apply.' }),
      step: Type.Optional(Type.Number({ minimum: 1, description: '1-based approved plan step number this patch implements.' })),
      stepId: Type.Optional(Type.String({ description: 'Approved AiEditPlan step id this patch implements.' })),
      description: Type.Optional(Type.String({ description: 'Brief description of the patch.' })),
    }),
    execute: async (_toolCallId, rawParams): Promise<AgentToolResult<unknown>> => {
      const guard = requireRead(ctx, 'doc_patch')
      if (guard) return guard

      const params = rawParams as {
        operation: PatchOperation
        anchor: PatchAnchor
        expectedOldText?: string
        newText: string
        step?: number
        stepId?: string
        description?: string
      }

      const planGuard = resolvePatchPlanGuard(ctx, params)
      if (planGuard) return planGuard

      if (params.operation === 'rewrite') {
        if (!planAllowsRewrite(ctx) || (!isTranslationCommand(ctx.userCommand) && !hasRewriteKeyword(ctx.userCommand))) {
          return toolResult(
            'BLOCKED: rewrite is only allowed for translation or explicit rewrite plans.',
            { error: 'rewrite_not_allowed' },
          )
        }
        ctx.workingMarkdown = params.newText
      } else if (params.operation === 'append') {
        const separator = ctx.workingMarkdown.endsWith('\n') ? '\n' : '\n\n'
        ctx.workingMarkdown = ctx.workingMarkdown + separator + params.newText
      } else {
        const located = locateAnchor(ctx.workingMarkdown, params.anchor)
        if (!located) {
          return toolResult(
            `Anchor not found or ambiguous: ${JSON.stringify(params.anchor)}`,
            { error: 'anchor_not_found_or_ambiguous', anchor: params.anchor },
          )
        }

        const scopeGuard = requirePatchWithinPlanScope(ctx, params, located)
        if (scopeGuard) return scopeGuard

        if (params.expectedOldText && ctx.workingMarkdown.slice(located.start, located.end) !== params.expectedOldText) {
          const exact = locateExpectedTextNearAnchor(ctx.workingMarkdown, params.expectedOldText, located)
          if (!exact) {
            return toolResult(
              'BLOCKED: expectedOldText does not match the target range and could not be located near the planned anchor.',
              {
                error: 'expected_old_text_mismatch',
                targetPreview: located.preview,
              },
            )
          }
          located.start = exact.start
          located.end = exact.end
          located.startLine = exact.startLine
          located.endLine = exact.endLine
          located.preview = exact.preview
        }

        if (params.operation === 'replace') {
          const before = ctx.workingMarkdown.slice(0, located.start)
          const after = ctx.workingMarkdown.slice(located.end)
          ctx.workingMarkdown = before + params.newText + after
        } else if (params.operation === 'insert_before') {
          const before = ctx.workingMarkdown.slice(0, located.start)
          const after = ctx.workingMarkdown.slice(located.start)
          const suffix = params.newText.endsWith('\n') || after.startsWith('\n') ? '' : '\n'
          ctx.workingMarkdown = before + params.newText + suffix + after
        } else if (params.operation === 'insert_after') {
          const before = ctx.workingMarkdown.slice(0, located.end)
          const after = ctx.workingMarkdown.slice(located.end)
          const prefix = before.endsWith('\n') || params.newText.startsWith('\n') ? '' : '\n'
          const suffix = params.newText.endsWith('\n') || after.startsWith('\n') ? '' : '\n'
          ctx.workingMarkdown = before + prefix + params.newText + suffix + after
        }
      }

      ctx.editRound++
      ctx.editLog.push({ tool: 'doc_patch', description: params.description, timestamp: Date.now() })
      ctx.emitReviewDraft(ctx.workingMarkdown)

      const diff = buildDiffSummary(ctx.originalMarkdown, ctx.workingMarkdown)
      const lineCount = getLines(ctx.workingMarkdown).length
      logger.info({ operation: params.operation, lineCount, diff }, 'doc_patch applied')
      let response = `Patch applied (${params.operation}). Updated document has ${lineCount} lines.\nDiff summary: ${JSON.stringify(diff)}`
      if (ctx.planSteps.length > 0) response += '\n\n' + planProgressSummary(ctx.planSteps)
      return toolResult(response, { operation: params.operation, lineCount, diff })
    },
  }
}

// ─── doc_insert ──────────────────────────────────────────────────────────────

export function createDocInsertTool(ctx: DocEditContext): AgentTool {
  return {
    name: 'doc_insert',
    label: '插入内容',
    description: `Insert content at a specific position in the document. Use when you need to add content at a location other than the end.

Position can be specified by either:
- after_text: Exact text to find; new content is inserted immediately after it.
- at_line: Line number (1-based) to insert before.

Use exactly one positioning method. The same search constraints as doc_edit apply to after_text (exact match, min 10 chars).`,
    parameters: Type.Object({
      content: Type.String({ description: 'The markdown content to insert.' }),
      after_text: Type.Optional(Type.String({ description: 'Exact text to find; content is inserted right after this text. Must be >= 10 chars and unique.' })),
      at_line: Type.Optional(Type.Number({ description: '1-based line number. Content is inserted before this line.' })),
      description: Type.Optional(Type.String({ description: 'Brief description of the inserted content.' })),
    }),
    execute: async (_toolCallId, rawParams): Promise<AgentToolResult<unknown>> => {
      const guard = requireRead(ctx, 'doc_insert')
      if (guard) return guard
      const operationGuard = requireActivePlanOperation(ctx, 'doc_insert', ['insert_before', 'insert_after'])
      if (operationGuard) return operationGuard

      const params = rawParams as {
        content: string
        after_text?: string
        at_line?: number
        description?: string
      }

      logger.debug({
        hasAfterText: !!params.after_text,
        atLine: params.at_line,
        contentLength: params.content.length,
        description: params.description,
      }, 'doc_insert invoked')

      if (!params.after_text && params.at_line == null) {
        logger.warn({}, 'doc_insert rejected: no position specified')
        return toolResult(
          'ERROR: You must specify either after_text or at_line to indicate where to insert. Use doc_append if you want to add to the end.',
          { error: 'no_position' },
        )
      }

      if (params.after_text && params.at_line != null) {
        logger.warn({}, 'doc_insert rejected: both after_text and at_line specified')
        return toolResult(
          'ERROR: Specify only one positioning method: either after_text OR at_line, not both.',
          { error: 'ambiguous_position' },
        )
      }

      if (params.after_text) {
        const resolution = resolveUniqueSubstring(ctx.workingMarkdown, params.after_text)
        if (!resolution.ok) {
          return toolResult(resolution.message, {
            error: resolution.error,
            ...('suggestions' in resolution ? { suggestions: resolution.suggestions } : {}),
          })
        }

        const insertPos = resolution.index + params.after_text.length
        const before = ctx.workingMarkdown.slice(0, insertPos)
        const after = ctx.workingMarkdown.slice(insertPos)
        const separator = before.endsWith('\n') ? '' : '\n'
        ctx.workingMarkdown = before + separator + params.content + (after.startsWith('\n') ? '' : '\n') + after
      } else {
        const lines = ctx.workingMarkdown.split('\n')
        const lineIdx = params.at_line! - 1

        if (lineIdx < 0 || lineIdx > lines.length) {
          return toolResult(
            `Line number ${params.at_line} is out of range (document has ${lines.length} lines). Use a value between 1 and ${lines.length + 1}.`,
            { error: 'line_out_of_range', totalLines: lines.length },
          )
        }

        lines.splice(lineIdx, 0, params.content)
        ctx.workingMarkdown = lines.join('\n')
      }

      ctx.editLog.push({ tool: 'doc_insert', description: params.description, timestamp: Date.now() })
      ctx.emitReviewDraft(ctx.workingMarkdown)

      const lineCount = ctx.workingMarkdown.split('\n').length
      logger.info({ lineCount, contentLength: params.content.length, method: params.after_text ? 'after_text' : 'at_line' }, 'doc_insert succeeded')
      let insertResponse = `Content inserted successfully.\n\nUpdated document (${lineCount} lines):\n\n${addLineNumbers(ctx.workingMarkdown)}\n\nVerify the insertion is correct.`
      if (ctx.planSteps.length > 0) {
        insertResponse += '\n\n' + planProgressSummary(ctx.planSteps)
      }
      return toolResult(insertResponse, { lineCount })
    },
  }
}

// ─── doc_append ──────────────────────────────────────────────────────────────

export function createDocAppendTool(ctx: DocEditContext): AgentTool {
  return {
    name: 'doc_append',
    label: '追加内容',
    description:
      'Append content to the end of the document. Use for adding summaries, continuations, or any new section. The original content remains untouched. Returns the updated document for verification.',
    parameters: Type.Object({
      content: Type.String({ description: 'The markdown content to append at the end of the document.' }),
      description: Type.Optional(
        Type.String({ description: 'Brief description of the appended content.' }),
      ),
    }),
    execute: async (_toolCallId, rawParams): Promise<AgentToolResult<unknown>> => {
      const guard = requireRead(ctx, 'doc_append')
      if (guard) return guard
      const operationGuard = requireActivePlanOperation(ctx, 'doc_append', ['append'])
      if (operationGuard) return operationGuard

      const params = rawParams as { content: string; description?: string }
      logger.debug({ contentLength: params.content.length, description: params.description }, 'doc_append invoked')

      const separator = ctx.workingMarkdown.endsWith('\n') ? '\n' : '\n\n'
      ctx.workingMarkdown = ctx.workingMarkdown + separator + params.content

      ctx.editLog.push({ tool: 'doc_append', description: params.description, timestamp: Date.now() })
      ctx.emitReviewDraft(ctx.workingMarkdown)

      const lineCount = ctx.workingMarkdown.split('\n').length
      logger.info({ lineCount, appendedLength: params.content.length }, 'doc_append succeeded')
      let appendResponse = `Content appended successfully.\n\nUpdated document (${lineCount} lines):\n\n${addLineNumbers(ctx.workingMarkdown)}\n\nVerify the appended content is correct.`
      if (ctx.planSteps.length > 0) {
        appendResponse += '\n\n' + planProgressSummary(ctx.planSteps)
      }
      return toolResult(appendResponse, { lineCount })
    },
  }
}

// ─── doc_rewrite ─────────────────────────────────────────────────────────────

export function createDocRewriteTool(ctx: DocEditContext): AgentTool {
  return {
    name: 'doc_rewrite',
    label: '重写文档',
    description: `⚠️ DANGEROUS OPERATION — Replaces the ENTIRE document. All original content will be lost.

Preconditions (ALL must be met or the tool will reject):
1. You must have called doc_read to confirm the original content.
2. You must have called doc_plan with intent_classification.user_intent = "rewrite".
3. The user's command must contain explicit rewrite keywords (重写/重做/从头再来/rewrite/redo).
4. Existing content and the new requirement must be fundamentally incompatible — local edits via doc_edit cannot achieve the goal.

If you just want to ADD new content → use doc_append or doc_insert.
If you want to MODIFY parts → use doc_edit.
Only use doc_rewrite for full translations or complete content replacement.`,
    parameters: Type.Object({
      content: Type.String({ description: 'The new document content in markdown.' }),
      rationale: Type.String({ description: 'Explain specifically: (1) why doc_edit cannot achieve this, (2) what percentage of the original content must change, (3) what user keyword triggered this rewrite.' }),
      description: Type.Optional(
        Type.String({ description: 'Brief description of the rewrite.' }),
      ),
    }),
    execute: async (_toolCallId, rawParams): Promise<AgentToolResult<unknown>> => {
      const guard = requireRead(ctx, 'doc_rewrite')
      if (guard) return guard

      if (!ctx.hasPlan) {
        return toolResult(
          'BLOCKED: doc_rewrite requires plan mode. Call doc_plan first and include a rewrite step before rewriting the full document.',
          { error: 'doc_plan_required_for_rewrite' },
        )
      }

      const operationGuard = requireActivePlanOperation(ctx, 'doc_rewrite', ['rewrite'])
      if (operationGuard) return operationGuard

      const params = rawParams as { content: string; rationale: string; description?: string }
      logger.debug({ planIntent: ctx.planIntent, rationale: params.rationale?.slice(0, 100) }, 'doc_rewrite invoked')

      if (!planAllowsRewrite(ctx)) {
        logger.warn({ planIntent: ctx.planIntent }, 'doc_rewrite blocked: plan intent is not rewrite')
        return toolResult(
          'BLOCKED: doc_rewrite rejected because your accepted plan does not include a rewrite operation. ' +
          'Use doc_edit for modifications or doc_append for additions instead.',
          { error: 'intent_not_rewrite', planIntent: ctx.planIntent },
        )
      }

      if (!isTranslationCommand(ctx.userCommand) && !hasRewriteKeyword(ctx.userCommand)) {
        logger.warn({ command: ctx.userCommand.slice(0, 80) }, 'doc_rewrite blocked: no rewrite keyword in user command')
        return toolResult(
          'BLOCKED: doc_rewrite rejected because the user\'s command does not contain explicit rewrite keywords. ' +
          `Checked for: ${REWRITE_KEYWORDS.join(', ')}. ` +
          'The user likely wants targeted edits (doc_edit) or content addition (doc_append), not a full rewrite. Translation is the exception. ' +
          'Re-evaluate the user\'s intent and use the appropriate tool.',
          { error: 'no_rewrite_keyword' },
        )
      }

      const originalCharCount = ctx.workingMarkdown.length
      const prevLineCount = ctx.workingMarkdown.split('\n').length

      if (originalCharCount > REWRITE_CONFIRM_THRESHOLD) {
        const cmdLower = ctx.userCommand.toLowerCase()
        const isTranslation = cmdLower.includes('翻译') || cmdLower.includes('translat')

        if (!isTranslation) {
          const commonChars = countCommonChars(ctx.workingMarkdown, params.content)
          const changeRatio = 1 - commonChars / Math.max(originalCharCount, 1)

          if (changeRatio < 0.5) {
            logger.warn({ changeRatio: Math.round(changeRatio * 100), originalCharCount }, 'doc_rewrite blocked: insufficient change ratio')
            return toolResult(
              `BLOCKED: The new content shares ~${Math.round((1 - changeRatio) * 100)}% similarity with the original ` +
              `(${originalCharCount} chars). This suggests doc_edit would suffice for the changes. ` +
              'doc_rewrite should only be used when >50% of content fundamentally changes. ' +
              'Use doc_edit for the specific parts that need changing.',
              { error: 'insufficient_change_ratio', changeRatio: Math.round(changeRatio * 100), originalChars: originalCharCount },
            )
          }
        }
      }

      ctx.workingMarkdown = params.content
      ctx.editLog.push({ tool: 'doc_rewrite', description: params.description, timestamp: Date.now() })
      ctx.emitReviewDraft(ctx.workingMarkdown)

      const newLineCount = ctx.workingMarkdown.split('\n').length
      logger.info({
        prevLineCount,
        newLineCount,
        prevCharCount: originalCharCount,
        newCharCount: ctx.workingMarkdown.length,
      }, 'doc_rewrite executed')
      let rewriteResponse =
        `⚠️ Document rewritten (${prevLineCount} lines / ${originalCharCount} chars → ${newLineCount} lines / ${ctx.workingMarkdown.length} chars).\n\n` +
        `Updated document:\n\n${addLineNumbers(ctx.workingMarkdown)}\n\n` +
        'IMPORTANT: Carefully verify that no important content was unintentionally lost.'
      if (ctx.planSteps.length > 0) {
        rewriteResponse += '\n\n' + planProgressSummary(ctx.planSteps)
      }
      return toolResult(
        rewriteResponse,
        { prevLineCount, newLineCount, prevCharCount: originalCharCount, newCharCount: ctx.workingMarkdown.length },
      )
    },
  }
}

function countCommonChars(a: string, b: string): number {
  const freqA = new Map<string, number>()
  for (const ch of a) freqA.set(ch, (freqA.get(ch) ?? 0) + 1)
  let common = 0
  for (const ch of b) {
    const count = freqA.get(ch) ?? 0
    if (count > 0) {
      common++
      freqA.set(ch, count - 1)
    }
  }
  return common
}

// ─── doc_diff ────────────────────────────────────────────────────────────────

export function createDocDiffTool(ctx: DocEditContext): AgentTool {
  return {
    name: 'doc_diff',
    label: '差异摘要',
    description: 'Return a deterministic summary of changes between the original and current working document.',
    parameters: Type.Object({}),
    execute: async (): Promise<AgentToolResult<unknown>> => {
      const diff = buildDiffSummary(ctx.originalMarkdown, ctx.workingMarkdown)
      return toolResult(
        `Diff summary:\n${JSON.stringify(diff, null, 2)}`,
        diff,
      )
    },
  }
}

// ─── doc_verify ──────────────────────────────────────────────────────────────

export function createDocVerifyTool(ctx: DocEditContext): AgentTool {
  return {
    name: 'doc_verify',
    label: '验证编辑',
    description: 'Verify the current working document against the accepted plan using deterministic safety checks.',
    parameters: Type.Object({
      notes: Type.Optional(Type.String({ description: 'Brief model-side verification notes.' })),
    }),
    execute: async (_toolCallId, rawParams): Promise<AgentToolResult<unknown>> => {
      const params = rawParams as { notes?: string }
      const result = verifyWorkingDocument(ctx, params.notes)

      return toolResult(
        `Verification ${result.passed ? 'passed' : 'failed'}:\n${JSON.stringify(result, null, 2)}`,
        result,
      )
    },
  }
}

// ─── build ───────────────────────────────────────────────────────────────────

export function buildDocEditTools(ctx: DocEditContext): AgentTool[] {
  return [
    createDocReadTool(ctx),
    createDocOutlineTool(ctx),
    createDocInspectTool(ctx),
    createDocPlanTool(ctx),
    createDocPlanUpdateTool(ctx),
    createClarifyTool(ctx),
    createDocLocateTool(ctx),
    createDocPatchTool(ctx),
    createDocEditTool(ctx),
    createDocInsertTool(ctx),
    createDocAppendTool(ctx),
    createDocRewriteTool(ctx),
    createDocDiffTool(ctx),
    createDocVerifyTool(ctx),
  ]
}
