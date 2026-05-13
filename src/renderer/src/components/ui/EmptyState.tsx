import type { ReactNode } from "react";

export interface EmptyStateProps {
  icon?: ReactNode;
  title: string;
  description?: string;
  action?: ReactNode;
}

export function EmptyState({ icon, title, description, action }: EmptyStateProps) {
  return (
    <div className="flex h-full select-none flex-col items-center justify-center gap-4 text-[var(--ui-muted)]">
      {icon && <div className="opacity-45">{icon}</div>}
      <div className="space-y-1 text-center">
        <div className="text-[15px] font-medium text-[var(--ui-muted)]">{title}</div>
        {description && <div className="text-[13px] opacity-80">{description}</div>}
      </div>
      {action}
    </div>
  );
}
