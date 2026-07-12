import type { HTMLAttributes } from "react";
import { cx } from "./utils";

export type SkeletonProps = HTMLAttributes<HTMLDivElement>;

export function Skeleton({ className, ...props }: SkeletonProps) {
  return (
    <div
      aria-hidden="true"
      className={cx(
        "relative overflow-hidden rounded-[var(--radius-lg)] bg-[color-mix(in_srgb,var(--on-surface)_7%,transparent)]",
        "before:absolute before:inset-0 before:-translate-x-full before:bg-[linear-gradient(90deg,transparent,color-mix(in_srgb,var(--surface)_36%,transparent),transparent)] before:motion-safe:animate-[skeleton-shimmer_1.4s_ease-in-out_infinite] motion-reduce:before:hidden",
        className,
      )}
      {...props}
    />
  );
}
