import type { ButtonHTMLAttributes, ReactNode } from "react";
import { cx } from "./utils";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";
export type ButtonSize = "sm" | "md";

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  icon?: ReactNode;
  trailingIcon?: ReactNode;
  loading?: boolean;
}

const variantClasses: Record<ButtonVariant, string> = {
  primary: "bg-[var(--ui-accent)] text-white hover:opacity-90",
  secondary: "bg-[var(--ui-hover)] text-[var(--ui-text)] hover:bg-[var(--ui-active)]",
  ghost: "bg-transparent text-[var(--ui-muted)] hover:bg-[var(--ui-hover)] hover:text-[var(--ui-text)]",
  danger: "bg-[var(--ui-danger-bg)] text-[var(--ui-danger)] hover:opacity-90",
};

const sizeClasses: Record<ButtonSize, string> = {
  sm: "h-8 gap-1.5 rounded-lg px-3 text-[13px]",
  md: "h-9 gap-2 rounded-lg px-3.5 text-[13px]",
};

export function Button({
  variant = "secondary",
  size = "sm",
  icon,
  trailingIcon,
  loading = false,
  disabled,
  className,
  children,
  type = "button",
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      className={cx(
        "inline-flex cursor-pointer select-none items-center justify-center border-0 font-medium transition-[background,color,opacity,transform] duration-[120ms] active:scale-[0.98] disabled:cursor-default disabled:opacity-60 disabled:active:scale-100",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ui-focus)] focus-visible:ring-offset-0",
        sizeClasses[size],
        variantClasses[variant],
        className,
      )}
      disabled={disabled || loading}
      {...props}
    >
      {icon}
      <span>{loading ? "处理中..." : children}</span>
      {trailingIcon}
    </button>
  );
}
