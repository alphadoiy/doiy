import type { ReactNode } from "react";

interface KnowledgeModalProps {
  open: boolean;
  title: string;
  description?: ReactNode;
  content?: ReactNode;
  inputValue?: string;
  inputPlaceholder?: string;
  onInputChange?: (value: string) => void;
  onInputEnter?: () => void;
  confirmText: string;
  confirmVariant?: "primary" | "danger";
  confirmDisabled?: boolean;
  confirmLoading?: boolean;
  cancelText?: string;
  maxWidthClassName?: string;
  onConfirm: () => void;
  onCancel: () => void;
}

export default function KnowledgeModal({
  open,
  title,
  description,
  content,
  inputValue,
  inputPlaceholder,
  onInputChange,
  onInputEnter,
  confirmText,
  confirmVariant = "primary",
  confirmDisabled = false,
  confirmLoading = false,
  cancelText = "取消",
  maxWidthClassName = "max-w-[420px]",
  onConfirm,
  onCancel,
}: KnowledgeModalProps) {
  if (!open) return null;

  const isDanger = confirmVariant === "danger";

  return (
    <div
      className="fixed inset-0 z-[1200] flex items-center justify-center bg-black/35"
      onClick={onCancel}
    >
      <div
        className={`w-[calc(100vw-32px)] ${maxWidthClassName} rounded-xl border border-[var(--kb-menu-border)] bg-[var(--kb-menu-bg)] p-4 shadow-[0_20px_40px_rgba(0,0,0,0.25),0_4px_12px_rgba(0,0,0,0.12)]`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 text-[15px] font-semibold text-[var(--on-surface)]">
          {title}
        </div>

        {typeof inputValue === "string" && onInputChange && (
          <input
            className="h-9 w-full rounded-lg border border-[var(--kb-border)] bg-[var(--kb-card)] px-2.5 text-[13px] text-[var(--on-surface)] outline-none transition-colors focus:border-[var(--kb-accent)]"
            autoFocus
            value={inputValue}
            onChange={(e) => onInputChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !confirmDisabled && !confirmLoading) onInputEnter?.();
              if (e.key === "Escape") onCancel();
            }}
            placeholder={inputPlaceholder}
          />
        )}

        {description && (
          <div className="mb-3 text-[13px] leading-[1.6] text-[var(--on-surface-variant)]">
            {description}
          </div>
        )}

        {content && <div className="mb-3">{content}</div>}

        <div className="mt-3.5 flex justify-end gap-2">
          <button
            className="h-8 cursor-pointer rounded-lg bg-[var(--kb-hover)] px-3 text-[13px] text-[var(--on-surface)] transition-colors hover:bg-[var(--kb-active)] disabled:cursor-default disabled:opacity-60"
            onClick={onCancel}
            disabled={confirmLoading}
          >
            {cancelText}
          </button>
          <button
            className={`h-8 cursor-pointer rounded-lg px-3 text-[13px] transition-colors disabled:cursor-default disabled:opacity-60 ${
              isDanger
                ? "bg-[var(--kb-danger-bg)] text-[var(--kb-danger-fg)] hover:opacity-90"
                : "bg-[var(--kb-accent)] text-white hover:opacity-90"
            }`}
            onClick={onConfirm}
            disabled={confirmDisabled || confirmLoading}
          >
            {confirmLoading ? "处理中..." : confirmText}
          </button>
        </div>
      </div>
    </div>
  );
}
