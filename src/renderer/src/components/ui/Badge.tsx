import type { HTMLAttributes, ReactNode } from "react";
import { cx } from "./utils";

export type BadgeTone = "neutral" | "accent" | "success" | "warning" | "danger";

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  tone?: BadgeTone;
  icon?: ReactNode;
}

const toneClasses: Record<BadgeTone, string> = {
  neutral: "bg-[var(--ui-hover)] text-[var(--ui-muted)]",
  accent: "bg-[color-mix(in_oklch,var(--ui-accent)_16%,transparent)] text-[var(--ui-accent)]",
  success: "bg-[color-mix(in_oklch,var(--ui-success)_16%,transparent)] text-[var(--ui-success)]",
  warning: "bg-[color-mix(in_oklch,var(--ui-warning)_20%,transparent)] text-[var(--ui-warning)]",
  danger: "bg-[var(--ui-danger-bg)] text-[var(--ui-danger)]",
};

export function Badge({ tone = "neutral", icon, className, children, ...props }: BadgeProps) {
  return (
    <span
      className={cx(
        "inline-flex h-6 items-center gap-1 rounded-md px-2 text-[12px] font-medium leading-none",
        toneClasses[tone],
        className,
      )}
      {...props}
    >
      {icon}
      {children}
    </span>
  );
}
