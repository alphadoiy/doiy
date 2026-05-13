import type { ReactNode } from "react";
import { Dialog, Input } from "../ui";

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
  return (
    <Dialog
      open={open}
      title={title}
      description={description}
      confirmText={confirmText}
      confirmVariant={confirmVariant}
      confirmDisabled={confirmDisabled}
      confirmLoading={confirmLoading}
      cancelText={cancelText}
      maxWidthClassName={maxWidthClassName}
      onConfirm={onConfirm}
      onCancel={onCancel}
    >
      {typeof inputValue === "string" && onInputChange && (
        <Input
          autoFocus
          value={inputValue}
          onChange={(event) => onInputChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !confirmDisabled && !confirmLoading) onInputEnter?.();
            if (event.key === "Escape") onCancel();
          }}
          placeholder={inputPlaceholder}
        />
      )}
      {content}
    </Dialog>
  );
}
