# UI Component Guardrails

This project keeps shared interaction patterns in `src/renderer/src/components/ui`.

## Sidebar Lists

- Sidebar list item actions must use `SidebarItemActions` and `SidebarItemActionButton`.
- Active list items keep actions visible; inactive list items reveal actions on hover or focus.
- Action buttons use fixed `h-7 w-7 rounded-md` sizing through the shared component.
- Destructive actions use `tone="danger"` and the shared confirmation modal.

## Confirmations

- Do not add `window.confirm` for product UI.
- Use `KnowledgeModal` for delete, rename, and other confirmation flows until a more generic modal replaces it.
- Destructive confirmations should use `confirmVariant="danger"`.

## Ladle Stories

- New shared UI components should include a nearby `*.stories.tsx` file.
- Stories should cover normal, active, hover-like/focus-like, long text, and destructive states when relevant.
- Stories should avoid real Electron IPC and use pure fixtures or presenter components.
