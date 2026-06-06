import type { ButtonHTMLAttributes, ReactNode } from "react";
import { cx } from "./utils";

export type IconButtonVariant = "ghost" | "secondary" | "danger";
export type IconButtonSize = "sm" | "md";

export interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: IconButtonVariant;
  size?: IconButtonSize;
  icon: ReactNode;
}

const variantClasses: Record<IconButtonVariant, string> = {
  ghost: "bg-transparent text-[var(--ui-muted)] hover:bg-[var(--ui-hover)] hover:text-[var(--ui-text)]",
  secondary: "bg-[var(--ui-hover)] text-[var(--ui-text)] hover:bg-[var(--ui-active)]",
  danger: "bg-transparent text-[var(--ui-danger)] hover:bg-[var(--ui-danger-bg)]",
};

const sizeClasses: Record<IconButtonSize, string> = {
  sm: "h-[var(--control-height-sm)] w-[var(--control-height-sm)] rounded-[var(--control-radius-sm)]",
  md: "h-[var(--control-height-md)] w-[var(--control-height-md)] rounded-[var(--control-radius-md)]",
};

export function IconButton({
  variant = "ghost",
  size = "sm",
  icon,
  className,
  type = "button",
  ...props
}: IconButtonProps) {
  return (
    <button
      type={type}
      className={cx(
        "inline-flex shrink-0 cursor-pointer select-none items-center justify-center border-0 transition-[background,color,opacity,transform] duration-[120ms] active:scale-95 disabled:cursor-default disabled:opacity-40 disabled:active:scale-100",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ui-focus)]",
        sizeClasses[size],
        variantClasses[variant],
        className,
      )}
      {...props}
    >
      {icon}
    </button>
  );
}
