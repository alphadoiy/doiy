# OpenClaw-Inspired Memory and Wiki Upgrade

Date: 2026-05-23

## Direction

Doiy should keep three distinct knowledge layers:

- Knowledge base: raw evidence, citations, original documents, retrieval.
- Wiki: distilled knowledge graph, cross-links, evolving summaries, conflict notes.
- Memory: durable agent context, user preferences, project decisions, recurring constraints.

OpenClaw's useful pattern is not a single store. It is a lifecycle:

1. Recall a small amount of relevant memory before the main answer.
2. Keep memory auditable and editable.
3. Let background jobs consolidate knowledge, but gate what gets persisted.
4. Separate raw evidence from distilled or inferred knowledge.

## Current Upgrade

### Active Memory

`MemoryService` introduces `memory_items` as a first-class local table with layers:

- `profile`: stable user preferences.
- `project`: project decisions and constraints.
- `daily`: recent working context.
- `session`: short-lived context, reserved for future compaction flows.

Agent tools:

- `memory_search`: recall durable context.
- `memory_get`: read a specific memory item.
- `memory_write`: create a durable memory item with user approval.

`MemoryRecallService` runs before the main agent request and injects a short Active Memory section into the system prompt only when the query matches stored memory.

### Wiki Recall

`WikiRecallService` reads the wiki index and relevant content pages, then injects a short `Wiki Recall` section into default and knowledge agent prompts. Wiki recall is intentionally framed as distilled context, not raw evidence.

### Wiki Writeback Gate

`WikiWritebackGate` prevents every wiki-mode answer from becoming a new writeback job. It accepts only answers with durable signals such as decisions, architecture notes, risks, tradeoffs, or substantial long-form content.

Wiki write tools now require non-index pages to include `来源`, `依据`, `待验证`, `source`, or `evidence`, so self-iteration keeps provenance visible.

## Next Architectural Steps

1. Add a memory review UI for pending and active memory items.
2. Add memory compaction jobs that extract candidate memories from long chat sessions before history truncation.
3. Add embeddings for memory items and combine FTS + vector + recency/MMR.
4. Store wiki page provenance in structured sidecar metadata, not only Markdown text.
5. Add a wiki lint job for broken links, unsourced claims, stale source references, and conflicting statements.
