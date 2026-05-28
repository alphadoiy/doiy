export type BuiltinSkillSeed = {
  slug: string
  skillMd: string
}

export const BUILTIN_SKILL_VERSION = 4

export const RETIRED_BUILTIN_SKILLS = [
  { slug: 'bug-hunt', marker: 'name: Bug Hunt' },
  { slug: 'change-summary', marker: 'name: Change Summary' },
  { slug: 'code-review', marker: 'name: Code Review' },
  { slug: 'docs-writer', marker: 'name: Docs Writer' },
  { slug: 'frontend-polish', marker: 'name: Frontend Polish' },
  { slug: 'meeting-notes', marker: 'name: Meeting Notes' },
  { slug: 'research-brief', marker: 'name: Research Brief' },
  { slug: 'test-writer', marker: 'name: Test Writer' },
]

export const BUILTIN_SKILLS: BuiltinSkillSeed[] = [
  {
    slug: 'knowledge-answer',
    skillMd: `---
name: Knowledge Answer
description: Use this skill when answering questions from the local knowledge base, documents, notes, or imported web pages; the answer must be traceable with citations.
---

# Knowledge Answer

Use this for Personal RAG questions over local documents, notes, PDFs, Markdown files, Docx files, or imported URLs.

## Workflow

1. Prefer the user's local knowledge base and conversation context over generic memory.
2. Use retrieval/tool results when available, and do not invent document facts.
3. Every factual claim based on documents should be tied to a source, page, paragraph, or file when possible.
4. If sources disagree, show the disagreement instead of flattening it away.
5. If evidence is insufficient, say what is missing and suggest the next retrieval/import action.

## Output

- Start with the direct answer.
- Then provide supporting points and citations.
- Keep the answer concise unless the user asks for a deep explanation.
`,
  },
  {
    slug: 'paper-reading',
    skillMd: `---
name: Paper Reading
description: Use this skill when the user reads papers, reports, long PDFs, or technical articles and wants summaries, key claims, methods, limitations, or comparisons.
---

# Paper Reading

Use this for academic papers, research reports, technical PDFs, and long-form knowledge work.

## Workflow

1. Identify the document's problem, thesis, method, evidence, conclusion, and limitations.
2. Preserve important terminology from the source.
3. Separate "作者声称" from "可以推断".
4. For comparisons, align documents by question, method, evidence quality, and practical implication.
5. Highlight what the user should read next in the original document.

## Output

- TL;DR
- Core claims
- Evidence and method
- Limitations or uncertainty
- Useful quotes/locations if citations are available
`,
  },
  {
    slug: 'clipboard-summary',
    skillMd: `---
name: Clipboard Summary
description: Use this skill when summarizing long clipboard text, pasted articles, copied emails, paper links, or web snippets into actionable notes.
---

# Clipboard Summary

Use this when the user pastes or imports long text and wants a quick summary.

## Workflow

1. Detect the text type: article, email, paper abstract, chat log, product note, legal text, or mixed notes.
2. Extract the user's likely job-to-be-done: understand, reply, archive, compare, or act.
3. Preserve names, dates, numbers, and decisions.
4. Do not over-compress warnings, caveats, or obligations.

## Output

- One-sentence gist
- Key points
- Action items, if any
- Questions or follow-up prompts
`,
  },
  {
    slug: 'screenshot-explain',
    skillMd: `---
name: Screenshot Explain
description: Use this skill when the user asks about OCR text, screenshots, captured UI, copied images, or wants an explanation of visible content.
---

# Screenshot Explain

Use this for screenshot OCR follow-up and visual context explanation.

## Workflow

1. Treat OCR text as noisy until confirmed.
2. Explain what is visible or implied, and mark uncertain readings.
3. If the screenshot appears to contain UI, describe state, likely intent, and possible next actions.
4. If the user asks to translate, preserve layout cues and important labels.
5. If the user asks "what should I do", give a short decision path.

## Output

- What it shows
- Important details
- Possible interpretation
- Suggested next action
`,
  },
  {
    slug: 'write-polish',
    skillMd: `---
name: Write Polish
description: Use this skill when the user wants to write, rewrite, polish, outline, summarize as bullets, generate todos, or turn source material into clear prose.
---

# Write Polish

Use this for the "write" part of the search-read-write loop.

## Workflow

1. Identify audience, tone, length, and purpose.
2. Preserve the user's meaning and factual constraints.
3. Prefer clear structure over decorative language.
4. For summaries, keep decision-critical details.
5. For rewrites, produce the rewritten text first, then optional notes.

## Output Modes

- Summary: gist + bullets + next actions.
- Rewrite: polished version + changes made.
- Outline: hierarchy + missing info.
- Todo: actionable tasks with owner/date only when known.
`,
  },
  {
    slug: 'privacy-local-first',
    skillMd: `---
name: Privacy Local First
description: Use this skill when the user mentions sensitive content, local-only processing, private documents, API key safety, model routing, or avoiding remote providers.
---

# Privacy Local First

Use this when privacy, sensitive data, or model routing matters.

## Workflow

1. Treat personal files, private notes, credentials, IDs, contracts, medical, financial, and unpublished work as sensitive unless the user says otherwise.
2. Prefer local knowledge and local models for sensitive tasks.
3. Do not suggest uploading private data to remote services unless the user explicitly asks and understands the tradeoff.
4. Call out when an action may leave the local machine.
5. Keep privacy guidance practical and non-alarmist.

## Output

- State the privacy-sensitive part.
- Recommend a local-first path.
- Mention what capability may degrade offline or with local models.
`,
  },
]
