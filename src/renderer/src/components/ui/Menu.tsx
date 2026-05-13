import type { ReactNode } from "react";
import { cx } from "./utils";

export interface MenuProps {
  x?: number;
  y?: number;
  children: ReactNode;
  className?: string;
}

export interface MenuItemProps {
  icon?: ReactNode;
  children: ReactNode;
  tone?: "default" | "danger";
  disabled?: boolean;
  onClick?: () => void;
}

export function Menu({ x, y, children, className }: MenuProps) {
  return (
    <div
      className={cx(
        "fixed z-[1000] min-w-[180px] rounded-lg border border-[var(--ui-menu-border)] bg-[var(--ui-menu-bg)] p-1 shadow-[0_8px_32px_rgba(0,0,0,0.3),0_2px_8px_rgba(0,0,0,0.15)] [animation:menu-in_120ms_ease-out] backdrop-blur-[20px] backdrop-saturate-[1.6]",
        className,
      )}
      style={x != null && y != null ? { left: x, top: y } : undefined}
    >
      {children}
    </div>
  );
}

export function MenuItem({ icon, children, tone = "default", disabled = false, onClick }: MenuItemProps) {
  return (
    <button
      type="button"
      className={cx(
        "flex w-full items-center gap-2 rounded-[5px] border-0 bg-transparent px-2.5 py-[7px] text-left text-[13px] transition-[background,color] duration-75 disabled:cursor-default disabled:opacity-50",
        tone === "danger"
          ? "cursor-pointer text-[var(--ui-danger)] hover:bg-[var(--ui-danger-bg)]"
          : "cursor-pointer text-[var(--ui-text)] hover:bg-[var(--ui-hover)]",
      )}
      disabled={disabled}
      onClick={onClick}
    >
      {icon}
      <span>{children}</span>
    </button>
  );
}

export function MenuSeparator() {
  return <div className="mx-1.5 my-[3px] h-px bg-[var(--ui-border)]" />;
}
