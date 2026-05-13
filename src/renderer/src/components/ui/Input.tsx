import type { InputHTMLAttributes } from "react";
import { cx } from "./utils";

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  invalid?: boolean;
}

export function Input({ invalid = false, className, ...props }: InputProps) {
  return (
    <input
      className={cx(
        "h-9 w-full rounded-lg border bg-[var(--ui-control)] px-2.5 text-[13px] text-[var(--ui-text)] outline-none transition-colors placeholder:text-[var(--ui-muted)]",
        invalid ? "border-[var(--ui-danger)]" : "border-[var(--ui-border)] focus:border-[var(--ui-accent)]",
        className,
      )}
      {...props}
    />
  );
}
