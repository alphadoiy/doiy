import type { ReactNode } from 'react'

const rows = Array.from({ length: 28 }, (_, index) => ({
  id: index + 1,
  title: `Scroll item ${String(index + 1).padStart(2, '0')}`,
  body: index % 3 === 0
    ? 'Longer content demonstrates how the rail stays quiet until the user needs it.'
    : 'Compact row with subdued contrast.',
}))

const columns = Array.from({ length: 12 }, (_, index) => `Column ${index + 1}`)

export default {
  title: 'UI/Scrollbars',
}

function Panel({
  title,
  children,
  className = '',
}: {
  title: string
  children: ReactNode
  className?: string
}) {
  return (
    <section className={`min-w-0 rounded-2xl border border-[var(--kb-border)] bg-[color-mix(in_oklch,var(--surface-container),transparent_32%)] shadow-[0_1px_0_rgba(255,255,255,0.06)_inset,0_18px_48px_-26px_rgba(0,0,0,0.26)] backdrop-blur-xl ${className}`}>
      <header className="flex h-12 items-center border-b border-[var(--kb-border)] px-4">
        <h2 className="truncate text-[13px] font-semibold text-[var(--on-surface)]">{title}</h2>
      </header>
      {children}
    </section>
  )
}

export const Unified = () => (
  <div className="grid max-w-[980px] gap-5">
    <div className="space-y-1">
      <h1 className="text-[18px] font-semibold tracking-tight text-[var(--on-surface)]">Unified Scrollbars</h1>
      <p className="max-w-[680px] text-[12px] leading-5 text-[var(--on-surface-variant)]">
        Shared scrollbar tokens for content panes, sidebars, chat, knowledge, document viewers, and stable tool panels.
      </p>
    </div>

    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_280px]">
      <Panel title="Content pane">
        <div className="doiy-scrollbar doiy-scrollbar-stable h-[320px] overflow-y-auto p-3">
          <div className="space-y-2">
            {rows.map((row) => (
              <div
                key={row.id}
                className="rounded-lg border border-[var(--kb-border)] bg-[color-mix(in_oklch,var(--surface),transparent_25%)] px-3 py-2"
              >
                <div className="text-[12px] font-medium text-[var(--on-surface)]">{row.title}</div>
                <div className="mt-1 truncate text-[11px] text-[var(--on-surface-variant)]">{row.body}</div>
              </div>
            ))}
          </div>
        </div>
      </Panel>

      <Panel title="Compact sidebar">
        <div className="chat-sidebar-scroll h-[320px] overflow-y-auto p-2">
          {rows.map((row) => (
            <button
              key={row.id}
              type="button"
              className="mb-1 flex h-10 w-full items-center rounded-lg px-3 text-left text-[12px] text-[var(--on-surface-variant)] transition-colors hover:bg-[var(--kb-hover)] hover:text-[var(--on-surface)]"
            >
              <span className="truncate">{row.title}</span>
            </button>
          ))}
        </div>
      </Panel>
    </div>

    <Panel title="Horizontal overflow">
      <div className="doiy-scrollbar overflow-x-auto p-3">
        <div className="grid min-w-[980px] grid-cols-12 gap-2">
          {columns.map((column) => (
            <div
              key={column}
              className="h-24 rounded-xl border border-[var(--kb-border)] bg-[color-mix(in_oklch,var(--surface),transparent_18%)] p-3 text-[12px] font-medium text-[var(--on-surface)]"
            >
              {column}
            </div>
          ))}
        </div>
      </div>
    </Panel>
  </div>
)
