import type { ReactNode } from "react";
import { Button, type ButtonVariant } from "./Button";
import { cx } from "./utils";

export interface DialogProps {
  open: boolean;
  title: string;
  description?: ReactNode;
  children?: ReactNode;
  confirmText?: string;
  confirmVariant?: ButtonVariant;
  confirmDisabled?: boolean;
  confirmLoading?: boolean;
  cancelText?: string;
  maxWidthClassName?: string;
  onConfirm?: () => void;
  onCancel: () => void;
}

export function Dialog({
  open,
  title,
  description,
  children,
  confirmText,
  confirmVariant = "primary",
  confirmDisabled = false,
  confirmLoading = false,
  cancelText = "取消",
  maxWidthClassName = "max-w-[420px]",
  onConfirm,
  onCancel,
}: DialogProps) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[1200] flex items-center justify-center bg-black/35" onClick={onCancel}>
      <div
        className={cx(
          "w-[calc(100vw-32px)] rounded-xl border border-[var(--ui-menu-border)] bg-[var(--ui-menu-bg)] p-4 shadow-[0_20px_40px_rgba(0,0,0,0.25),0_4px_12px_rgba(0,0,0,0.12)]",
          maxWidthClassName,
        )}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="mb-3 text-[15px] font-semibold text-[var(--ui-text)]">{title}</div>
        {description && <div className="mb-3 text-[13px] leading-[1.6] text-[var(--ui-muted)]">{description}</div>}
        {children && <div className="mb-3">{children}</div>}
        {(confirmText || onConfirm) && (
          <div className="mt-3.5 flex justify-end gap-2">
            <Button variant="secondary" onClick={onCancel} disabled={confirmLoading}>
              {cancelText}
            </Button>
            <Button
              variant={confirmVariant}
              onClick={onConfirm}
              disabled={confirmDisabled}
              loading={confirmLoading}
            >
              {confirmText}
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
