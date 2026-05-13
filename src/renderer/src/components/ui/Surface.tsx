import type { HTMLAttributes } from "react";
import { cx } from "./utils";

export interface SurfaceProps extends HTMLAttributes<HTMLDivElement> {
  interactive?: boolean;
}

export function Surface({ interactive = false, className, ...props }: SurfaceProps) {
  return (
    <div
      className={cx(
        "rounded-lg border border-[var(--ui-border)] bg-[var(--ui-card)]",
        interactive && "transition-[border-color,background,transform] duration-150 hover:border-[var(--ui-border-strong)] hover:bg-[var(--ui-hover)]",
        className,
      )}
      {...props}
    />
  );
}
