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
    <div className="kb-modal-overlay" onClick={onCancel}>
      <div className="kb-modal" onClick={(e) => e.stopPropagation()}>
        <div className="kb-modal-title">{title}</div>

        {typeof inputValue === "string" && onInputChange && (
          <input
            className="kb-modal-input"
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

        {description && <div className="kb-modal-text">{description}</div>}

        <div className="kb-modal-actions">
          <button className="kb-modal-btn" onClick={onCancel}>
            {cancelText}
          </button>
          <button
            className={`kb-modal-btn ${confirmVariant === "danger" ? "danger" : "primary"}`}
            onClick={onConfirm}
          >
            {confirmText}
          </button>
        </div>
      </div>
    </div>
  );
}
