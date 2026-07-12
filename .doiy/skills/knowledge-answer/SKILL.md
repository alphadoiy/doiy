---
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
