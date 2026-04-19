import { Type } from '@mariozechner/pi-ai'
import type { AgentTool, AgentToolResult } from '@mariozechner/pi-agent-core'
import type { AiEditProgressStage, AiEditClarifyRequest, AiEditClarifyResponse } from '@/shared/ipc'
import { getLogger } from '../../logging/LoggerService'

const logger = getLogger('ai-edit.tools')

export interface DocEditContext {
  workingMarkdown: string
  selectionText: string | null
  editLog: Array<{ tool: string; description?: string; timestamp: number }>
  hasReadDoc: boolean
  hasPlan: boolean
  planIntent: 'add' | 'modify' | 'rewrite' | null
  editRound: number
  userCommand: string
  emitProgress: (stage: AiEditProgressStage, progress: number, message: string, currentStep?: { index: number; total: number; description: string }) => void
  requestClarification: (req: AiEditClarifyRequest) => Promise<AiEditClarifyResponse>
  sessionPreferences: Map<string, string>
}

const MAX_EDIT_ROUNDS = 5
const MIN_SEARCH_LENGTH = 10
const REWRITE_CONFIRM_THRESHOLD = 200

function addLineNumbers(text: string): string {
  return text
    .split('\n')
    .map((line, i) => `${i + 1}| ${line}`)
    .join('\n')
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

function ok<T>(text: string, details: T): AgentToolResult<T> {
  return { content: [{ type: 'text', text }], details }
}

function fail<T>(text: string, details: T): AgentToolResult<T> {
  return { content: [{ type: 'text', text }], details }
}

function requireReadAndPlan(ctx: DocEditContext, toolName: string): AgentToolResult<unknown> | null {
  if (!ctx.hasReadDoc) {
    logger.warn({ tool: toolName }, 'tool blocked: doc_read not called')
    return fail(
      'ERROR: You must call doc_read first to understand the document before editing. Call doc_read now.',
      { error: 'doc_read_required' },
    )
  }
  if (!ctx.hasPlan) {
    logger.warn({ tool: toolName }, 'tool blocked: doc_plan not called')
    return fail(
      'ERROR: You must call doc_plan first to outline your editing strategy. Call doc_plan now.',
      { error: 'doc_plan_required' },
    )
  }
  return null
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
      ctx.emitProgress('understanding', 20, '正在读取文档...')
      ctx.hasReadDoc = true
      const lineCount = ctx.workingMarkdown.split('\n').length
      const charCount = ctx.workingMarkdown.length
      logger.info({ lineCount, charCount }, 'doc_read executed')
      const numbered = addLineNumbers(ctx.workingMarkdown)
      return ok(
        `Document (${lineCount} lines, ${charCount} chars):\n\n${numbered}`,
        { lineCount, charCount },
      )
    },
  }
}

// ─── doc_plan ────────────────────────────────────────────────────────────────

export function createDocPlanTool(ctx: DocEditContext): AgentTool {
  return {
    name: 'doc_plan',
    label: '编辑计划',
    description: `Output your editing plan BEFORE making any edits. This is REQUIRED after doc_read and before any editing tool.

You MUST include an intent_classification to answer:
1. Is the user asking to【新增/add】,【修改/modify】, or【重写/rewrite】content?
2. Where should new/changed content go in the document?
3. Will existing content be affected? If so, which parts?

Default bias: **conservative editing**. Unless the user explicitly says "重写/rewrite/从头再来", always prefer doc_edit or doc_append over doc_rewrite.`,
    parameters: Type.Object({
      intent_classification: Type.Object({
        user_intent: Type.Union([
          Type.Literal('add'),
          Type.Literal('modify'),
          Type.Literal('rewrite'),
        ], { description: 'Is the user asking to add new content, modify existing content, or fully rewrite? Default to "modify" if ambiguous.' }),
        target_position: Type.String({ description: 'Where in the document the changes should apply (e.g. "end of document", "paragraph 2", "throughout").' }),
        affects_existing: Type.Boolean({ description: 'Will existing content be modified or deleted?' }),
        affected_parts: Type.Optional(Type.String({ description: 'Which specific parts of existing content will be affected, if any.' })),
      }),
      analysis: Type.String({ description: 'Your understanding of the document structure, content, and the user\'s intent.' }),
      plan: Type.Array(
        Type.Object({
          step: Type.Number({ description: 'Step number.' }),
          action: Type.Union([
            Type.Literal('doc_edit'),
            Type.Literal('doc_append'),
            Type.Literal('doc_insert'),
            Type.Literal('doc_rewrite'),
            Type.Literal('clarify'),
          ], { description: 'Which tool to use.' }),
          target: Type.String({ description: 'What part of the document this step targets.' }),
          rationale: Type.String({ description: 'Why this change is needed.' }),
        }),
      ),
    }),
    execute: async (_toolCallId, rawParams): Promise<AgentToolResult<unknown>> => {
      ctx.emitProgress('planning', 40, '正在分析编辑方案...')

      const params = rawParams as {
        intent_classification: {
          user_intent: 'add' | 'modify' | 'rewrite'
          target_position: string
          affects_existing: boolean
          affected_parts?: string
        }
        analysis: string
        plan: Array<{ step: number; action: string; target: string; rationale: string }>
      }

      const { intent_classification: intent, plan } = params
      ctx.hasPlan = true
      ctx.planIntent = intent.user_intent

      logger.info({
        intent: intent.user_intent,
        position: intent.target_position,
        affectsExisting: intent.affects_existing,
        stepCount: plan.length,
        tools: plan.map((s) => s.action),
      }, 'doc_plan intent classified')

      const usesRewrite = plan.some((s) => s.action === 'doc_rewrite')
      if (usesRewrite && intent.user_intent !== 'rewrite') {
        logger.warn({ intent: intent.user_intent }, 'doc_plan rejected: rewrite in plan but intent is not rewrite')
        return fail(
          `PLAN REJECTED: Your plan uses doc_rewrite but the classified intent is "${intent.user_intent}", not "rewrite". ` +
          'doc_rewrite is only allowed when intent is "rewrite". ' +
          'Revise your plan to use doc_edit or doc_append instead, then call doc_plan again.',
          { error: 'rewrite_intent_mismatch' },
        )
      }

      const REWRITE_KEYWORDS = ['重写', '重做', '从头再来', '全部替换', 'rewrite', 'redo', 'start over']
      if (usesRewrite) {
        const commandLower = ctx.userCommand.toLowerCase()
        const hasKeyword = REWRITE_KEYWORDS.some((kw) => commandLower.includes(kw))
        if (!hasKeyword) {
          logger.warn({ command: ctx.userCommand.slice(0, 80) }, 'doc_plan rejected: rewrite without keyword in user command')
          return fail(
            'PLAN REJECTED: Your plan uses doc_rewrite but the user\'s command does not contain rewrite keywords ' +
            `(${REWRITE_KEYWORDS.join(', ')}). The user likely wants targeted edits or appending, not a full rewrite. ` +
            'Revise your plan to use doc_edit or doc_append, then call doc_plan again.',
            { error: 'rewrite_keyword_missing', checkedKeywords: REWRITE_KEYWORDS },
          )
        }
      }

      ctx.editLog.push({ tool: 'doc_plan', description: `${plan.length}-step plan (intent: ${intent.user_intent})`, timestamp: Date.now() })
      logger.info({ stepCount: plan.length, intent: intent.user_intent }, 'doc_plan accepted')

      let response = `Plan accepted (${plan.length} steps, intent: ${intent.user_intent}).`
      if (intent.user_intent === 'add') {
        response += ' Remember: use doc_append or doc_insert to add content. Do NOT modify existing text.'
      } else if (intent.user_intent === 'modify') {
        response += ' Remember: use doc_edit for in-place changes. Do NOT rewrite the entire document.'
      }
      response += ' Proceed with your edits.'

      return ok(response, { stepCount: plan.length, intent: intent.user_intent })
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
          return ok(
            `Using previous choice from this session: "${cachedOption.label}" (id: ${cachedChoice}). No need to ask the user again.`,
            { selectedOptionId: cachedChoice, fromCache: true },
          )
        }
      }

      ctx.emitProgress('clarifying', 50, '等待用户确认...')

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

      return ok(resultText, { selectedOptionId: response.selectedOptionId, customInput: response.customInput })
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
      const guard = requireReadAndPlan(ctx, 'doc_edit')
      if (guard) return guard

      const params = rawParams as {
        operations: Array<{ search: string; replace: string }>
        description?: string
      }

      ctx.editRound++
      logger.debug({ round: ctx.editRound, opCount: params.operations.length, description: params.description }, 'doc_edit invoked')
      if (ctx.editRound > MAX_EDIT_ROUNDS) {
        logger.warn({ round: ctx.editRound }, 'doc_edit max rounds exceeded')
        return fail(
          `ERROR: Maximum edit rounds (${MAX_EDIT_ROUNDS}) reached. Stop editing and finalize. If your edits keep failing, simplify your approach.`,
          { error: 'max_rounds_exceeded', round: ctx.editRound },
        )
      }

      ctx.emitProgress('executing', 65 + Math.min(ctx.editRound * 5, 20), '正在应用修改...', {
        index: ctx.editRound,
        total: MAX_EDIT_ROUNDS,
        description: params.description ?? '搜索替换',
      })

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
        if (op.search.length < MIN_SEARCH_LENGTH) {
          results.push({
            status: 'rejected',
            search: op.search,
            reason: `Search string too short (${op.search.length} chars, minimum ${MIN_SEARCH_LENGTH}). Include more surrounding context to ensure a unique match.`,
          })
          continue
        }

        const idx = ctx.workingMarkdown.indexOf(op.search)
        if (idx === -1) {
          const suggestions = findFuzzyMatches(ctx.workingMarkdown, op.search)
          results.push({
            status: 'not_found',
            search: op.search.length > 80 ? op.search.slice(0, 80) + '…' : op.search,
            reason: suggestions.length > 0
              ? 'Exact match not found. Did you mean one of these similar passages? Copy the exact text from below.'
              : 'Exact match not found and no similar text detected. Call doc_read to re-examine the document.',
            suggestions: suggestions.length > 0 ? suggestions : undefined,
          })
          continue
        }

        const secondIdx = ctx.workingMarkdown.indexOf(op.search, idx + 1)
        if (secondIdx !== -1) {
          const lineNum1 = ctx.workingMarkdown.slice(0, idx).split('\n').length
          const lineNum2 = ctx.workingMarkdown.slice(0, secondIdx).split('\n').length
          results.push({
            status: 'rejected',
            search: op.search.length > 80 ? op.search.slice(0, 80) + '…' : op.search,
            reason: `Ambiguous: found at lines ${lineNum1} and ${lineNum2}. Include more surrounding context to make the match unique.`,
          })
          continue
        }

        ctx.workingMarkdown =
          ctx.workingMarkdown.slice(0, idx) + op.replace + ctx.workingMarkdown.slice(idx + op.search.length)
        applied++
        results.push({ status: 'applied', search: op.search.length > 80 ? op.search.slice(0, 80) + '…' : op.search })
      }

      ctx.editLog.push({ tool: 'doc_edit', description: params.description, timestamp: Date.now() })

      const failed = results.filter((r) => r.status !== 'applied')
      const lineCount = ctx.workingMarkdown.split('\n').length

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

      return ok(responseText, { applied, failed: failed.length, results, lineCount })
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
      const guard = requireReadAndPlan(ctx, 'doc_insert')
      if (guard) return guard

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
        return fail(
          'ERROR: You must specify either after_text or at_line to indicate where to insert. Use doc_append if you want to add to the end.',
          { error: 'no_position' },
        )
      }

      if (params.after_text && params.at_line != null) {
        logger.warn({}, 'doc_insert rejected: both after_text and at_line specified')
        return fail(
          'ERROR: Specify only one positioning method: either after_text OR at_line, not both.',
          { error: 'ambiguous_position' },
        )
      }

      ctx.emitProgress('executing', 75, '正在插入内容...')

      if (params.after_text) {
        if (params.after_text.length < MIN_SEARCH_LENGTH) {
          return fail(
            `Search string too short (${params.after_text.length} chars, minimum ${MIN_SEARCH_LENGTH}). Include more surrounding context.`,
            { error: 'search_too_short' },
          )
        }

        const idx = ctx.workingMarkdown.indexOf(params.after_text)
        if (idx === -1) {
          const suggestions = findFuzzyMatches(ctx.workingMarkdown, params.after_text)
          let msg = 'Exact match not found for after_text.'
          if (suggestions.length > 0) {
            msg += ' Did you mean one of these?\n' + suggestions.join('\n')
          } else {
            msg += ' Call doc_read to re-examine the document.'
          }
          return fail(msg, { error: 'not_found', suggestions })
        }

        const secondIdx = ctx.workingMarkdown.indexOf(params.after_text, idx + 1)
        if (secondIdx !== -1) {
          const l1 = ctx.workingMarkdown.slice(0, idx).split('\n').length
          const l2 = ctx.workingMarkdown.slice(0, secondIdx).split('\n').length
          return fail(
            `Ambiguous: after_text found at lines ${l1} and ${l2}. Include more context to disambiguate.`,
            { error: 'ambiguous' },
          )
        }

        const insertPos = idx + params.after_text.length
        const before = ctx.workingMarkdown.slice(0, insertPos)
        const after = ctx.workingMarkdown.slice(insertPos)
        const separator = before.endsWith('\n') ? '' : '\n'
        ctx.workingMarkdown = before + separator + params.content + (after.startsWith('\n') ? '' : '\n') + after
      } else {
        const lines = ctx.workingMarkdown.split('\n')
        const lineIdx = params.at_line! - 1

        if (lineIdx < 0 || lineIdx > lines.length) {
          return fail(
            `Line number ${params.at_line} is out of range (document has ${lines.length} lines). Use a value between 1 and ${lines.length + 1}.`,
            { error: 'line_out_of_range', totalLines: lines.length },
          )
        }

        lines.splice(lineIdx, 0, params.content)
        ctx.workingMarkdown = lines.join('\n')
      }

      ctx.editLog.push({ tool: 'doc_insert', description: params.description, timestamp: Date.now() })

      const lineCount = ctx.workingMarkdown.split('\n').length
      logger.info({ lineCount, contentLength: params.content.length, method: params.after_text ? 'after_text' : 'at_line' }, 'doc_insert succeeded')
      return ok(
        `Content inserted successfully.\n\nUpdated document (${lineCount} lines):\n\n${addLineNumbers(ctx.workingMarkdown)}\n\nVerify the insertion is correct.`,
        { lineCount },
      )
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
      const guard = requireReadAndPlan(ctx, 'doc_append')
      if (guard) return guard

      ctx.emitProgress('executing', 80, '正在追加内容...')

      const params = rawParams as { content: string; description?: string }
      logger.debug({ contentLength: params.content.length, description: params.description }, 'doc_append invoked')

      const separator = ctx.workingMarkdown.endsWith('\n') ? '\n' : '\n\n'
      ctx.workingMarkdown = ctx.workingMarkdown + separator + params.content

      ctx.editLog.push({ tool: 'doc_append', description: params.description, timestamp: Date.now() })

      const lineCount = ctx.workingMarkdown.split('\n').length
      logger.info({ lineCount, appendedLength: params.content.length }, 'doc_append succeeded')
      return ok(
        `Content appended successfully.\n\nUpdated document (${lineCount} lines):\n\n${addLineNumbers(ctx.workingMarkdown)}\n\nVerify the appended content is correct.`,
        { lineCount },
      )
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
      const guard = requireReadAndPlan(ctx, 'doc_rewrite')
      if (guard) return guard

      const params = rawParams as { content: string; rationale: string; description?: string }
      logger.debug({ planIntent: ctx.planIntent, rationale: params.rationale?.slice(0, 100) }, 'doc_rewrite invoked')

      if (ctx.planIntent !== 'rewrite') {
        logger.warn({ planIntent: ctx.planIntent }, 'doc_rewrite blocked: plan intent is not rewrite')
        return fail(
          `BLOCKED: doc_rewrite rejected because your doc_plan classified the intent as "${ctx.planIntent}", not "rewrite". ` +
          'You cannot use doc_rewrite unless the plan intent is "rewrite". ' +
          'Use doc_edit for modifications or doc_append for additions instead.',
          { error: 'intent_not_rewrite', planIntent: ctx.planIntent },
        )
      }

      const REWRITE_KEYWORDS = ['重写', '重做', '从头再来', '全部替换', 'rewrite', 'redo', 'start over']
      const commandLower = ctx.userCommand.toLowerCase()
      const hasKeyword = REWRITE_KEYWORDS.some((kw) => commandLower.includes(kw))
      if (!hasKeyword) {
        logger.warn({ command: ctx.userCommand.slice(0, 80) }, 'doc_rewrite blocked: no rewrite keyword in user command')
        return fail(
          'BLOCKED: doc_rewrite rejected because the user\'s command does not contain explicit rewrite keywords. ' +
          `Checked for: ${REWRITE_KEYWORDS.join(', ')}. ` +
          'The user likely wants targeted edits (doc_edit) or content addition (doc_append), not a full rewrite. ' +
          'Re-evaluate the user\'s intent and use the appropriate tool.',
          { error: 'no_rewrite_keyword' },
        )
      }

      ctx.emitProgress('executing', 80, '正在重写文档...')

      const originalCharCount = ctx.workingMarkdown.length
      const prevLineCount = ctx.workingMarkdown.split('\n').length

      if (originalCharCount > REWRITE_CONFIRM_THRESHOLD) {
        const isTranslation = commandLower.includes('翻译') || commandLower.includes('translat')

        if (!isTranslation) {
          const commonChars = countCommonChars(ctx.workingMarkdown, params.content)
          const changeRatio = 1 - commonChars / Math.max(originalCharCount, 1)

          if (changeRatio < 0.5) {
            logger.warn({ changeRatio: Math.round(changeRatio * 100), originalCharCount }, 'doc_rewrite blocked: insufficient change ratio')
            return fail(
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

      const newLineCount = ctx.workingMarkdown.split('\n').length
      logger.info({
        prevLineCount,
        newLineCount,
        prevCharCount: originalCharCount,
        newCharCount: ctx.workingMarkdown.length,
      }, 'doc_rewrite executed')
      return ok(
        `⚠️ Document rewritten (${prevLineCount} lines / ${originalCharCount} chars → ${newLineCount} lines / ${ctx.workingMarkdown.length} chars).\n\n` +
        `Updated document:\n\n${addLineNumbers(ctx.workingMarkdown)}\n\n` +
        'IMPORTANT: Carefully verify that no important content was unintentionally lost.',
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

// ─── build ───────────────────────────────────────────────────────────────────

export function buildDocEditTools(ctx: DocEditContext): AgentTool[] {
  return [
    createDocReadTool(ctx),
    createDocPlanTool(ctx),
    createClarifyTool(ctx),
    createDocEditTool(ctx),
    createDocInsertTool(ctx),
    createDocAppendTool(ctx),
    createDocRewriteTool(ctx),
  ]
}
