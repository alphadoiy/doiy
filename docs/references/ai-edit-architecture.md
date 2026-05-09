# AI Edit Architecture

This document is the current reference for Doiy's note AI editing flow.

## Goals

AI editing should be safe, reviewable, and easy to iterate. The implementation follows a staged workflow:

1. Plan Mode: inspect the note and create a structured edit plan.
2. Edit Mode: apply only the approved plan with guarded document tools.
3. Verify Mode: run deterministic safety checks before exposing the final review.

Simple, low-risk requests can skip user approval when the model sets `requiresApproval=false`, but every edit still creates a plan internally.

## Runtime Flow

The renderer starts an edit through `startAiEdit`. The main process creates a `DocEditContext`, builds the document tools, and runs the pi agent.

Important files:

- `src/main/services/aiEdit/AiEditService.ts`: session lifecycle, prompt assembly, IPC stream events, final verification, eval candidate export.
- `src/main/services/agent/tools/docEditTools.ts`: tool construction and document mutation.
- `src/main/services/agent/tools/docEditTypes.ts`: shared tool/context types.
- `src/main/services/agent/tools/docEditPolicy.ts`: reusable guard policy used by tools and evals.
- `src/shared/ipc.ts`: public IPC event/request types.
- `src/shared/aiEditPresentation.ts`: shared user-facing labels for AI edit tools.

## Plan Model

`AiEditPlan` is the contract between planning, execution, UI, and verification.

Required plan fields include:

- `intent`: polish, summarize, continue, expand, shorten, translate, restructure, or custom.
- `scope`: smallest safe scope, including an optional anchor.
- `steps`: executable steps with operation and acceptance criteria.
- `risks`: known risks to show during review.
- `verificationChecklist`: checks expected after editing.
- `requiresApproval`: whether to pause for user approval before edits.

Display boundary:

- Keep execution anchors in plan data (`scope.anchor`, `step.target`) for tool matching and guardrails.
- Provide user-facing display text separately (`scope.displayText`, `step.displayText`).
- Renderer must prefer `displayText` and must not parse or sanitize markdown anchors itself.

The plan is emitted to the renderer through `ai-edit.plan.created`. If approval is required, `ai-edit.plan.review` pauses the agent until the user approves, revises, or cancels.

## Tool Guardrails

All mutating tools require:

- `doc_read` first.
- `doc_plan` before editing.
- An active `in_progress` plan step.
- The tool operation to match the active step operation.

`doc_patch` is the preferred mutation tool. It also checks plan scope:

- `append` scope only permits append operations.
- `document` scope permits broad operations.
- `selection`, `paragraph`, and `section` scopes require the target text or anchor preview to match the plan scope anchor when an anchor exists.

`expectedOldText` fallback is intentionally local. If the initially resolved anchor does not match `expectedOldText`, the fallback can only relocate the text near the planned anchor. It must not jump to an unrelated global match.

## Verification

`verifyWorkingDocument` produces:

- `issues`: blocking failures.
- `warnings`: non-blocking problems that should be logged and captured.
- `diff`: deterministic line-level summary.
- `checklist`: the plan verification checklist.

Blocking issues currently include:

- No accepted plan.
- No document change after planned edits.
- Large deletion outside rewrite.
- Existing-line removal in append scope.
- Heading removal outside rewrite.

Unfinished plan-step bookkeeping is a warning, not a blocking issue. This prevents a valid edit from being lost because the model forgot to mark a step as completed.

The service runs final verification before emitting `ai-edit.completed`.

## Renderer Interaction

The editor UI is centered within the right-side editor panel, not the whole app route.

Key files:

- `AiEditBar.tsx`: composer, quick actions, lightweight running status.
- `AiProgressBar.tsx`: collapsible plan/task stack.
- `AiPlanReviewCard.tsx`: editable approval card for risky plans.
- `AiDiffReviewBar.tsx`: accept/reject review actions in review mode.
- `ai-edit.css`: AI edit UI styles.
- `useAiEditStore.ts`: streaming state, pending approvals, suggestions, accept/reject behavior.

Do not show raw tool names such as `doc_patch` in primary user-facing text. Use `getAiEditToolLabel` from `src/shared/aiEditPresentation.ts`.

Interaction rules:

- Plan card shows only user task steps, not internal tool call traces.
- Internal tool calls are considered diagnostic telemetry, not primary UX content.
- Bottom review bar appears only after editing finishes and store status is `reviewing`.

## Evaluation

The eval project lives in `evals/ai-edit`.

Commands:

```bash
pnpm ai-edit:eval:typecheck
pnpm ai-edit:eval
pnpm ai-edit:eval:guards
```

`ai-edit:eval` checks curated plan and edit candidates.

`ai-edit:eval:guards` checks reusable guard policy, including:

- Patch scope cannot escape the approved plan scope.
- Append scope is append-only.
- Unfinished plan steps are warnings rather than blocking failures.

Live successful sessions are appended to `evals/ai-edit/results/latest-candidates.json` when that directory exists. Promote real failures from that file into curated cases.

## Extension Guidelines

When adding a new AI edit operation:

1. Add the operation to shared IPC types.
2. Add the plan schema/tool prompt guidance.
3. Add or update the guard policy in `docEditPolicy.ts`.
4. Add a presentation label in `aiEditPresentation.ts`.
5. Add deterministic eval coverage.
6. Keep UI text user-facing and avoid exposing raw tool names.

When adding new tools, prefer:

- Small tools with one responsibility.
- Guard checks before mutation.
- Structured details in tool results for eval/debugging.
- Renderer display labels via shared presentation metadata.
