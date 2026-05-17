function DebugButton({
  children,
  icon,
  onClick,
  disabled = false,
}: {
  children: React.ReactNode
  icon: React.ReactNode
  onClick: () => void
  disabled?: boolean
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className="inline-flex h-8 items-center gap-1.5 rounded-md border border-(--kb-border) bg-(--kb-card) px-3 text-[12px] font-medium text-(--on-surface) transition-colors duration-100 hover:bg-(--hover-bg) disabled:cursor-not-allowed disabled:opacity-45"
    >
      {icon}
      <span>{children}</span>
    </button>
  )
}

function MetricTile({
  label,
  value,
  hint,
}: {
  label: string
  value: string | number
  hint?: string
}) {
  return (
    <div className="min-w-0 rounded-lg border border-(--kb-border) bg-(--kb-card) px-3 py-2">
      <div className="truncate text-[11px] font-medium text-(--outline-variant)">{label}</div>
      <div className="mt-1 truncate text-[16px] font-semibold leading-5 text-(--on-surface)">{value}</div>
      {hint ? <div className="mt-1 truncate text-[10px] text-(--outline-variant)">{hint}</div> : null}
    </div>
  )
}

export { DebugButton, MetricTile }
