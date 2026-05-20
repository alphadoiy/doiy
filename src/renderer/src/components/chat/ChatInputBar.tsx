import { Square, ArrowUp } from 'lucide-react'
import { motion } from 'framer-motion'
import { useEffect, useRef } from 'react'
import RichInput from '../ui/RichInput'
import { useChatStore, selectChatIsSending } from '../../store/useChatStore'
import ModeSelector from './ModeSelector'

interface ChatInputBarProps {
  onHeightChange?: (height: number) => void
}

export default function ChatInputBar({ onHeightChange }: ChatInputBarProps) {
  const isSending = useChatStore(selectChatIsSending)
  const sendMessage = useChatStore((s) => s.sendMessage)
  const cancelActiveStream = useChatStore((s) => s.cancelActiveStream)
  const rootRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const node = rootRef.current
    if (!node || !onHeightChange) return

    const publish = () => onHeightChange(Math.ceil(node.getBoundingClientRect().height))
    publish()

    const observer = new ResizeObserver(publish)
    observer.observe(node)
    return () => observer.disconnect()
  }, [onHeightChange])

  const handleSubmit = (text: string) => {
    if (isSending) return
    void sendMessage(text, { source: 'chat' })
  }

  return (
    <div ref={rootRef} className="shrink-0 px-6 pb-5 pt-2">
      <div className="max-w-[800px] mx-auto w-full">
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
          className="w-full bg-(--chat-input-bg) backdrop-blur-[12px] border border-(--chat-input-border) rounded-2xl shadow-[0_1px_4px_rgba(0,0,0,0.02),0_4px_16px_rgba(0,0,0,0.03)] dark:shadow-[0_1px_4px_rgba(0,0,0,0.08),0_4px_16px_rgba(0,0,0,0.1)] transition-[border-color,box-shadow] duration-200 focus-within:border-black/[0.14] dark:focus-within:border-white/[0.16]"
          toolbarLeft={<ModeSelector />}
          toolbarRight={
            isSending ? (
              <motion.button
                type="button"
                className="w-8 h-8 border-0 rounded-lg bg-(--on-surface) text-white dark:text-[#1a1a1a] inline-flex items-center justify-center cursor-pointer transition-[opacity,transform] duration-150 opacity-80 hover:opacity-100 active:scale-95"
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
                data-rich-input-submit="true"
                whileTap={{ scale: 0.9 }}
              >
                <ArrowUp size={15} strokeWidth={2.2} />
              </motion.button>
            )
          }
        />
      </div>
    </div>
  )
}
