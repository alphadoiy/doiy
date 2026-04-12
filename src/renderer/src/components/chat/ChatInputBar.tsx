import { Square, ArrowUp, Loader2 } from 'lucide-react'
import { motion } from 'framer-motion'
import RichInput from '../ui/RichInput'
import { useChatStore, selectChatIsSending, selectChatError } from '../../store/useChatStore'

export default function ChatInputBar() {
  const isSending = useChatStore(selectChatIsSending)
  const error = useChatStore(selectChatError)
  const sendMessage = useChatStore((s) => s.sendMessage)
  const cancelActiveStream = useChatStore((s) => s.cancelActiveStream)

  const handleSubmit = (text: string) => {
    if (isSending) return
    void sendMessage(text, { source: 'chat' })
  }

  return (
    <div className="shrink-0 px-6 pb-5 pt-2">
      {/* Error alert */}
      {error && (
        <div className="mb-2 px-3 py-2 rounded-lg bg-(--chat-error-bg) border border-(--chat-error-border) text-[12px] text-(--kb-danger-fg) leading-5">
          {error}
        </div>
      )}

      <RichInput
        placeholder={isSending ? 'AI 正在回复…' : '输入消息，Enter 发送'}
        minHeight={44}
        maxHeight={160}
        fontSize="14px"
        paddingX="18px"
        paddingTop="13px"
        paddingBottom="8px"
        autoFocus
        onSubmit={handleSubmit}
        className="w-full max-w-[800px] mx-auto bg-(--chat-input-bg) backdrop-blur-[12px] border border-(--chat-input-border) rounded-2xl shadow-[0_1px_4px_rgba(0,0,0,0.02),0_4px_16px_rgba(0,0,0,0.03)] dark:shadow-[0_1px_4px_rgba(0,0,0,0.08),0_4px_16px_rgba(0,0,0,0.1)] transition-[border-color,box-shadow] duration-200 focus-within:border-black/[0.14] dark:focus-within:border-white/[0.16]"
        toolbarRight={
          isSending ? (
            <motion.button
              type="button"
              className="w-8 h-8 border-0 rounded-lg bg-(--kb-accent) text-white inline-flex items-center justify-center cursor-pointer transition-[opacity,transform] duration-150 hover:opacity-90 active:scale-95"
              onClick={() => void cancelActiveStream()}
              aria-label="停止生成"
              whileTap={{ scale: 0.9 }}
            >
              <Square size={14} strokeWidth={0} fill="currentColor" />
            </motion.button>
          ) : (
            <motion.button
              type="button"
              className="w-8 h-8 border-0 rounded-lg bg-(--on-surface) text-white dark:text-[#1a1a1a] inline-flex items-center justify-center cursor-pointer transition-[opacity,transform] duration-150 opacity-80 hover:opacity-100 active:scale-95"
              aria-label="发送"
              whileTap={{ scale: 0.9 }}
            >
              <ArrowUp size={15} strokeWidth={2.2} />
            </motion.button>
          )
        }
      />

      {/* Streaming indicator */}
      {isSending && (
        <div className="flex items-center justify-center gap-1.5 mt-2">
          <Loader2 size={12} strokeWidth={2} className="animate-spin text-(--outline-variant)" />
          <span className="text-[11px] text-(--outline-variant)">AI 正在思考…</span>
        </div>
      )}
    </div>
  )
}
