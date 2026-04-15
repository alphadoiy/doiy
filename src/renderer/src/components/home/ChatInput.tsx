import {
  Globe,
  Paperclip,
  ArrowUp,
  MessageSquare,
  ChevronDown,
} from "lucide-react";
import RichInput from "../ui/RichInput";

// ── Style constants ──────────────────────────────────────────────────────────

const CHIP_CLS =
  "inline-flex items-center gap-[5px] h-8 px-3 border border-black/10 dark:border-white/[0.12] rounded-full bg-white/50 dark:bg-white/[0.06] text-[var(--on-surface-variant)] text-[13px] cursor-pointer transition-[background,border-color,color] duration-[160ms] whitespace-nowrap hover:bg-white/80 dark:hover:bg-white/[0.12] hover:border-black/[0.15] dark:hover:border-white/[0.18] hover:text-[var(--on-surface)]";

const CHIP_ICON_CLS =
  "inline-flex items-center justify-center w-8 h-8 border border-black/10 dark:border-white/[0.12] rounded-full bg-white/50 dark:bg-white/[0.06] text-[var(--on-surface-variant)] text-sm font-semibold cursor-pointer transition-[background,border-color,color] duration-[160ms] hover:bg-white/80 dark:hover:bg-white/[0.12] hover:border-black/[0.15] dark:hover:border-white/[0.18] hover:text-[var(--on-surface)]";

// ── Component ────────────────────────────────────────────────────────────────

type ChatInputProps = {
  onSubmit?: (text: string) => void;
};

export default function ChatInput({ onSubmit }: ChatInputProps) {
  const handleSubmit = (text: string) => {
    onSubmit?.(text);
  };

  return (
    <RichInput
      placeholder="有问题尽管问 DOIY"
      minHeight={60}
      maxHeight={200}
      fontSize="15px"
      paddingX="24px"
      paddingTop="18px"
      paddingBottom="10px"
      autoFocus
      onSubmit={handleSubmit}
      className="w-full max-w-[740px] bg-white/55 dark:bg-white/[0.06] backdrop-blur-[20px] backdrop-saturate-[130%] border border-black/[0.08] dark:border-white/10 rounded-[22px] shadow-[0_2px_8px_rgba(0,0,0,0.02),0_8px_32px_rgba(0,0,0,0.04)] dark:shadow-[0_2px_8px_rgba(0,0,0,0.1),0_8px_32px_rgba(0,0,0,0.12)] transition-[border-color,box-shadow] duration-200 focus-within:border-black/[0.14] dark:focus-within:border-white/[0.18] focus-within:shadow-[0_2px_8px_rgba(0,0,0,0.03),0_12px_40px_rgba(0,0,0,0.05)] dark:focus-within:shadow-[0_2px_8px_rgba(0,0,0,0.12),0_12px_40px_rgba(0,0,0,0.16)]"
      toolbarLeft={
        <>
          <button type="button" className={CHIP_CLS}>
            <MessageSquare size={14} strokeWidth={1.8} />
            <span>对话模式</span>
            <ChevronDown size={12} strokeWidth={1.8} />
          </button>
          <button type="button" className={CHIP_CLS}>
            <Globe size={14} strokeWidth={1.8} />
            <span>DS 快速</span>
            <ChevronDown size={12} strokeWidth={1.8} />
          </button>
          <button type="button" className={CHIP_ICON_CLS}>
            @
          </button>
        </>
      }
      toolbarRight={
        <>
          <button
            type="button"
            className="w-[34px] h-[34px] border-0 rounded-[10px] bg-transparent text-[var(--outline-variant)] inline-flex items-center justify-center cursor-pointer transition-[background,color] duration-[160ms] hover:bg-black/[0.06] dark:hover:bg-white/[0.08] hover:text-[var(--on-surface-variant)]"
            aria-label="附件"
          >
            <Paperclip size={16} strokeWidth={1.8} />
          </button>
          <button
            type="button"
            className="w-9 h-9 border-0 rounded-xl bg-[var(--on-surface)] text-white dark:text-[#1a1a1a] inline-flex items-center justify-center cursor-pointer transition-[background,transform,opacity] duration-[160ms] opacity-85 hover:opacity-100 hover:scale-[1.04] active:scale-[0.96]"
            aria-label="发送"
            data-rich-input-submit="true"
          >
            <ArrowUp size={16} strokeWidth={2.2} />
          </button>
        </>
      }
    />
  );
}
