import type { ReactNode } from "react";

interface KnowledgeModalProps {
  open: boolean;
  title: string;
  description?: ReactNode;
  inputValue?: string;
  inputPlaceholder?: string;
  onInputChange?: (value: string) => void;
  onInputEnter?: () => void;
  confirmText: string;
  confirmVariant?: "primary" | "danger";
  cancelText?: string;
  onConfirm: () => void;
  onCancel: () => void;
}

export default function KnowledgeModal({
  open,
  title,
  description,
  inputValue,
  inputPlaceholder,
  onInputChange,
  onInputEnter,
  confirmText,
  confirmVariant = "primary",
  cancelText = "取消",
  onConfirm,
  onCancel,
}: KnowledgeModalProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[1200] flex items-center justify-center bg-black/35"
      onClick={onCancel}
    >
      <div
        className="w-[calc(100vw-32px)] max-w-[420px] rounded-xl border border-[var(--kb-menu-border)] bg-[var(--kb-menu-bg)] p-4 shadow-[0_20px_40px_rgba(0,0,0,0.25),0_4px_12px_rgba(0,0,0,0.12)]"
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
              if (e.key === "Enter") onInputEnter?.();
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

        <div className="mt-3.5 flex justify-end gap-2">
          <button
            className="h-8 cursor-pointer rounded-lg bg-[var(--kb-hover)] px-3 text-[13px] text-[var(--on-surface)] transition-colors hover:bg-[var(--kb-active)]"
            onClick={onCancel}
          >
            {cancelText}
          </button>
          <button
            className={`h-8 cursor-pointer rounded-lg px-3 text-[13px] transition-colors ${
              confirmVariant === "danger"
                ? "bg-[rgba(239,68,68,0.12)] text-[#ef4444] hover:bg-[rgba(239,68,68,0.18)]"
                : "bg-[var(--kb-accent)] text-white hover:opacity-90"
            }`}
            onClick={onConfirm}
          >
            {confirmText}
          </button>
        </div>
      </div>
    </div>
  );
}
