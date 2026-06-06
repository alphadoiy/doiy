import type { InputHTMLAttributes } from "react";
import { cx } from "./utils";

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  invalid?: boolean;
}

export function Input({ invalid = false, className, ...props }: InputProps) {
  return (
    <input
      className={cx(
        "h-[var(--control-height-md)] w-full rounded-[var(--control-radius-md)] border bg-[var(--ui-control)] px-[var(--control-px-md)] text-[length:var(--control-font-size)] font-[var(--control-font-weight)] text-[var(--ui-text)] outline-none transition-colors placeholder:text-[var(--ui-muted)]",
        invalid ? "border-[var(--ui-danger)]" : "border-[var(--ui-border)] focus:border-[var(--ui-accent)]",
        className,
      )}
      {...props}
    />
  );
}
