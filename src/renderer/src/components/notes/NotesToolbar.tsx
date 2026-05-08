import {
  Bold,
  Italic,
  Strikethrough,
  Code,
  Link,
  Image,
  Minus,
  CheckSquare,
  Heading1,
  Heading2,
  Heading3,
  List,
  ListOrdered,
  Quote,
  Undo,
  Redo,
  Sparkles,
} from 'lucide-react'
import { CODE_LANGUAGE_OPTIONS } from '@/shared/editor/code-languages'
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
  setCodeBlockLanguage,
  toggleTaskList,
  insertHorizontalRule,
  setLink,
  insertImage,
  execCommand,
} from './editor/editor-commands'
import { useProseMirrorEditorContext } from './editor/prosemirror-context'

interface ToolbarButtonProps {
  onClick: () => void
  active?: boolean
  disabled?: boolean
  title: string
  icon: React.ReactNode
}

function ToolbarButton({ onClick, active, disabled, title, icon }: ToolbarButtonProps) {
  return (
    <button
      onClick={onClick}
      title={title}
      disabled={disabled}
      className={[
        'rounded p-2 transition-colors no-drag',
        active
          ? 'bg-[color-mix(in_oklch,var(--kb-accent),transparent_86%)] text-[var(--kb-accent)]'
          : 'text-[var(--on-surface-variant)]',
        disabled ? 'cursor-not-allowed opacity-40' : 'hover:bg-[var(--kb-hover)]',
      ].join(' ')}
    >
      {icon}
    </button>
  )
}

export default function NotesToolbar() {
  const { view, editorState, isReadOnly, isAiReviewing, onOpenAiEdit } = useProseMirrorEditorContext()
  const toolbarState = useToolbarState()

  const disableAll = isReadOnly || !view
  const inCodeBlock = (() => {
    if (!editorState) return false
    const { $from } = editorState.selection
    for (let depth = $from.depth; depth >= 0; depth -= 1) {
      if ($from.node(depth).type.name === 'code_block') return true
    }
    return false
  })()

  return (
    <div className="flex items-center gap-1">
      <ToolbarButton
        onClick={() => execCommand(view, formatBold)}
        disabled={disableAll}
        active={toolbarState.isBold}
        title="加粗 (Cmd+B)"
        icon={<Bold size={16} />}
      />
      <ToolbarButton
        onClick={() => execCommand(view, formatItalic)}
        disabled={disableAll}
        active={toolbarState.isItalic}
        title="斜体 (Cmd+I)"
        icon={<Italic size={16} />}
      />
      <ToolbarButton
        onClick={() => execCommand(view, formatStrikethrough)}
        disabled={disableAll}
        active={toolbarState.isStrikethrough}
        title="删除线"
        icon={<Strikethrough size={16} />}
      />
      <ToolbarButton
        onClick={() => execCommand(view, formatInlineCode)}
        disabled={disableAll}
        active={toolbarState.isCode}
        title="行内代码"
        icon={<Code size={16} />}
      />
      <ToolbarButton
        onClick={() => setLink(view)}
        disabled={disableAll}
        active={toolbarState.isLink}
        title="链接"
        icon={<Link size={16} />}
      />
      <ToolbarButton
        onClick={() => insertImage(view)}
        disabled={disableAll}
        title="图片"
        icon={<Image size={16} />}
      />

      <div className="mx-1 h-6 w-px bg-[var(--kb-border)]" />

      <ToolbarButton
        onClick={() => formatHeading(view, 'h1')}
        disabled={disableAll}
        title="标题 1"
        icon={<Heading1 size={16} />}
      />
      <ToolbarButton
        onClick={() => formatHeading(view, 'h2')}
        disabled={disableAll}
        title="标题 2"
        icon={<Heading2 size={16} />}
      />
      <ToolbarButton
        onClick={() => formatHeading(view, 'h3')}
        disabled={disableAll}
        title="标题 3"
        icon={<Heading3 size={16} />}
      />

      <div className="mx-1 h-6 w-px bg-[var(--kb-border)]" />

      <ToolbarButton
        onClick={() => formatBulletList(view)}
        disabled={disableAll}
        title="无序列表"
        icon={<List size={16} />}
      />
      <ToolbarButton
        onClick={() => formatOrderedList(view)}
        disabled={disableAll}
        title="有序列表"
        icon={<ListOrdered size={16} />}
      />
      <ToolbarButton
        onClick={() => toggleTaskList(view)}
        disabled={disableAll}
        title="任务列表"
        icon={<CheckSquare size={16} />}
      />

      <div className="mx-1 h-6 w-px bg-[var(--kb-border)]" />

      <ToolbarButton
        onClick={() => formatQuote(view)}
        disabled={disableAll}
        title="引用"
        icon={<Quote size={16} />}
      />
      <ToolbarButton
        onClick={() => formatCodeBlock(view)}
        disabled={disableAll}
        title="代码块"
        icon={<Code size={16} />}
      />
      <ToolbarButton
        onClick={() => insertHorizontalRule(view)}
        disabled={disableAll}
        title="分隔线"
        icon={<Minus size={16} />}
      />

      {inCodeBlock && view ? (
        <select
          value={toolbarState.currentCodeLanguage}
          onChange={(event) => setCodeBlockLanguage(view, event.target.value)}
          disabled={disableAll}
          className="ml-2 rounded border border-[var(--kb-border)] bg-[color-mix(in_oklch,var(--surface-container),transparent_75%)] px-2 py-1 text-xs text-[var(--on-surface)]"
          title="代码语言"
        >
          {CODE_LANGUAGE_OPTIONS.map((option) => (
            <option key={option.value || 'plain-text'} value={option.value}>{option.label}</option>
          ))}
        </select>
      ) : null}

      <div className="mx-1 h-6 w-px bg-[var(--kb-border)]" />

      <ToolbarButton
        onClick={() => execCommand(view, undo)}
        disabled={disableAll}
        title="撤销 (Cmd+Z)"
        icon={<Undo size={16} />}
      />
      <ToolbarButton
        onClick={() => execCommand(view, redo)}
        disabled={disableAll}
        title="重做 (Cmd+Shift+Z)"
        icon={<Redo size={16} />}
      />

      <div className="mx-1 h-6 w-px bg-[var(--kb-border)]" />

      <ToolbarButton
        onClick={onOpenAiEdit}
        disabled={disableAll || isAiReviewing}
        title="AI 编辑 (Cmd+K)"
        icon={<Sparkles size={16} />}
      />
    </div>
  )
}
