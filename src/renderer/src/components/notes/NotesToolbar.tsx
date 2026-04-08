import {
  Bold,
  Italic,
  Strikethrough,
  Code,
  Heading1,
  Heading2,
  Heading3,
  List,
  ListOrdered,
  Quote,
  Undo,
  Redo,
} from 'lucide-react'
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext'
import { useToolbarState } from './editor/toolbar-state'
import {
  formatBold,
  formatItalic,
  formatStrikethrough,
  formatInlineCode,
  formatHeading,
  formatBulletList,
  formatOrderedList,
  formatQuote,
  formatCodeBlock,
  undo,
  redo,
} from './editor/editor-commands'

interface ToolbarButtonProps {
  onClick: () => void
  active?: boolean
  title: string
  icon: React.ReactNode
}

function ToolbarButton({ onClick, active, title, icon }: ToolbarButtonProps) {
  return (
    <button
      onClick={onClick}
      title={title}
      className={`
        p-2 rounded hover:bg-[var(--kb-card)] transition-colors no-drag
        ${active ? 'bg-[var(--kb-card)] text-[var(--kb-accent)]' : 'text-[var(--on-surface-variant)]'}
      `}
    >
      {icon}
    </button>
  )
}

export default function NotesToolbar() {
  const [editor] = useLexicalComposerContext()
  const toolbarState = useToolbarState()

  return (
    <div className="flex items-center gap-1">
      {/* 文本格式 */}
      <ToolbarButton
        onClick={() => formatBold(editor)}
        active={toolbarState.isBold}
        title="加粗 (Cmd+B)"
        icon={<Bold size={16} />}
      />
      <ToolbarButton
        onClick={() => formatItalic(editor)}
        active={toolbarState.isItalic}
        title="斜体 (Cmd+I)"
        icon={<Italic size={16} />}
      />
      <ToolbarButton
        onClick={() => formatStrikethrough(editor)}
        active={toolbarState.isStrikethrough}
        title="删除线"
        icon={<Strikethrough size={16} />}
      />
      <ToolbarButton
        onClick={() => formatInlineCode(editor)}
        active={toolbarState.isCode}
        title="行内代码"
        icon={<Code size={16} />}
      />

      <div className="w-px h-6 bg-[var(--kb-border)] mx-1" />

      {/* 标题 */}
      <ToolbarButton
        onClick={() => formatHeading(editor, 'h1')}
        title="标题 1"
        icon={<Heading1 size={16} />}
      />
      <ToolbarButton
        onClick={() => formatHeading(editor, 'h2')}
        title="标题 2"
        icon={<Heading2 size={16} />}
      />
      <ToolbarButton
        onClick={() => formatHeading(editor, 'h3')}
        title="标题 3"
        icon={<Heading3 size={16} />}
      />

      <div className="w-px h-6 bg-[var(--kb-border)] mx-1" />

      {/* 列表 */}
      <ToolbarButton
        onClick={() => formatBulletList(editor)}
        title="无序列表"
        icon={<List size={16} />}
      />
      <ToolbarButton
        onClick={() => formatOrderedList(editor)}
        title="有序列表"
        icon={<ListOrdered size={16} />}
      />

      <div className="w-px h-6 bg-[var(--kb-border)] mx-1" />

      {/* 块引用和代码块 */}
      <ToolbarButton
        onClick={() => formatQuote(editor)}
        title="引用"
        icon={<Quote size={16} />}
      />
      <ToolbarButton
        onClick={() => formatCodeBlock(editor)}
        title="代码块"
        icon={<Code size={16} />}
      />

      <div className="w-px h-6 bg-[var(--kb-border)] mx-1" />

      {/* 撤销/重做 */}
      <ToolbarButton
        onClick={() => undo(editor)}
        title="撤销 (Cmd+Z)"
        icon={<Undo size={16} />}
      />
      <ToolbarButton
        onClick={() => redo(editor)}
        title="重做 (Cmd+Shift+Z)"
        icon={<Redo size={16} />}
      />
    </div>
  )
}
