# AI Edit Evals

This subproject owns regression evaluation for Doiy's note AI editing flow.

The first version is intentionally offline and deterministic. It evaluates candidate `AiEditPlan` and edited Markdown outputs against curated cases, so prompt and tool changes can be checked before wiring in live model calls.

## Run

```sh
pnpm ai-edit:eval
```

Print JSON:

```sh
pnpm ai-edit:eval -- --json
```

Typecheck the eval runner:

```sh
pnpm ai-edit:eval:typecheck
```

Run deterministic tool/guard policy checks:

```sh
pnpm ai-edit:eval:guards
```

Evaluate a real run saved from the app or a model harness:

```sh
pnpm ai-edit:eval -- --candidates evals/ai-edit/results/run.json
```

During local development, completed AI edit sessions are appended to:

```sh
evals/ai-edit/results/latest-candidates.json
```

Those live candidates include the command, selected text, emitted plan, final Markdown, and capture time. They are not guaranteed to match `core.json` case ids, so use them as source material for promoting real failures into curated eval cases.

See also: `docs/references/ai-edit-architecture.md`.

## Candidate Format

```json
[
  {
    "caseId": "summary-append-no-delete",
    "plan": {
      "intent": "summarize",
      "scope": {
        "kind": "append",
        "reason": "..."
      },
      "userGoal": "...",
      "assumptions": [],
      "requiresApproval": false,
      "clarificationNeeded": false,
      "steps": [],
      "risks": [],
      "verificationChecklist": []
    },
    "editedMarkdown": "..."
  }
]
```

## What It Measures

- Plan intent classification.
- Edit scope selection.
- Clarification behavior.
- Allowed operation choice.
- Step count and acceptance criteria quality.
- Required and forbidden planning concepts.
- Edited Markdown preservation and target changes.
- Runtime verification pass/fail when a candidate includes verification output.
- Guard policy behavior such as append-only scopes and scoped patch constraints.

## Next Milestones

1. Promote real failures from `results/latest-candidates.json` into curated cases.
2. Add a model-backed plan generator adapter.
3. Add richer diff-aware rules for section and selection boundaries.
4. Add LLM judge checks for semantic preservation once deterministic checks are stable.
