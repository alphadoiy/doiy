# Notes Markdown GFM Baseline

Date: 2026-05-05

## Effective Change

- New notes Markdown baseline is now GFM-oriented.
- Notes storage remains ProseMirror JSON as the single source of truth.
- Migration V15 performs a one-time reset of all rows in `notes`.

## Official Syntax Surface (V1)

- Headings: `#` to `######`
- Inline: bold, italic, strikethrough, inline code, links
- Blocks: blockquote, bullet list, ordered list, task list, fenced code, table, horizontal rule
- Media: inline image

## Out of Scope (for now)

- Footnotes
- Math
- Callouts

## Notes

- Round-trip behavior is validated via `scripts/notes-markdown-roundtrip.ts`.
- Task list items are normalized into list item attrs in ProseMirror and serialized back to `- [ ]` / `- [x]` syntax.

## Editor Plugin Convergence

- `markdownInputRulesPlugin.ts`: markdown typing triggers (`#`, list markers, task list, fenced code, `---`).
- `listKeymapPlugin.ts`: list-centric key behaviors (`Enter`, `Backspace`, `Delete`, `Tab`, `Shift+Tab`).
- `blockKeymapPlugin.ts`: block-level behavior convergence (`Enter` in code block, `Mod+Enter` exit code block, block downgrade on `Backspace`).

Both `NotesEditorShell` and `MarkdownEditorShell` now consume the same plugins so behavior does not drift between note and wiki editors.

## Key Behavior Matrix (Notion-aligned)

- List item `Enter`:
  - non-empty item -> split into next item
  - empty item -> exit list
- List/paragraph boundary:
  - empty paragraph after list + `Backspace` -> remove paragraph and move cursor to list tail
  - empty paragraph before list + `Delete` -> remove paragraph and move cursor into list
- Code block:
  - `Enter` -> newline in code block
  - `Mod+Enter` -> exit code block into paragraph
- Block head `Backspace`:
  - heading/code block -> downgrade to paragraph
  - blockquote -> lift out of quote structure

## Validation Checklist

- `pnpm -s typecheck` passes.
- Toolbar commands can force-convert between list and non-list block types.
- Code language selector is visible whenever caret is inside a code block, even with no language set.
