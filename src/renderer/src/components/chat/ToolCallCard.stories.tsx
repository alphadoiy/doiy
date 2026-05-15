import type { ChatMessageToolPart } from '@/shared/ipc'
import ShinyText from '../ui/ShinyText/ShinyText'
import { ToolCallCard } from './ToolCallCard'
import { ToolIcon } from './tool-icons'

export default {
  title: 'Chat/ToolCallCard',
}

const baseTool: ChatMessageToolPart = {
  type: 'tool',
  toolCallId: 'tool-1',
  toolName: 'knowledge_search',
  status: 'done',
  input: JSON.stringify({ query: '工具调用渲染', limit: 5 }, null, 2),
  output: '找到 5 条相关片段，已按相关度排序。',
  display: {
    title: '搜索知识库：工具调用渲染',
    detail: '5 条结果',
    expandable: false,
    variant: 'search',
  },
}

const tools: ChatMessageToolPart[] = [
  {
    ...baseTool,
    toolCallId: 'running',
    toolName: 'read',
    status: 'running',
    input: JSON.stringify({ path: 'src/renderer/src/components/chat/ToolCallCard.tsx', startLine: 1, endLine: 80 }, null, 2),
    output: undefined,
    display: {
      title: '读取 src/renderer/src/components/chat/ToolCallCard.tsx:1-80',
      detail: '运行中',
      expandable: false,
      variant: 'read',
    },
  },
  {
    ...baseTool,
    toolCallId: 'rg-done',
    toolName: 'rg',
    status: 'done',
    input: JSON.stringify({ pattern: 'ToolCallCard', rootPath: 'src/renderer/src' }, null, 2),
    output: JSON.stringify({ matches: [{ path: 'src/renderer/src/components/chat/MessageBubble.tsx', line: 95, content: '<ToolCallCard part={part} />' }] }, null, 2),
    display: {
      title: '搜索 ToolCallCard',
      detail: '1 处匹配',
      expandable: false,
      variant: 'search',
    },
  },
  {
    ...baseTool,
    toolCallId: 'shell-done',
    toolName: 'shell',
    status: 'done',
    input: JSON.stringify({ command: 'pnpm -s typecheck' }, null, 2),
    output: JSON.stringify({ exitCode: 0, stdout: '', stderr: '' }, null, 2),
    display: {
      title: '运行 pnpm -s typecheck',
      detail: '完成',
      expandable: true,
      variant: 'run',
    },
  },
  {
    ...baseTool,
    toolCallId: 'error',
    toolName: 'shell',
    status: 'error',
    input: 'pnpm -s typecheck',
    output: 'Command failed with exit code 2.',
    display: {
      title: '运行 pnpm -s typecheck',
      detail: '失败',
      expandable: true,
      defaultExpanded: true,
      variant: 'run',
    },
  },
]

const toolNames = [
  'read',
  'glob',
  'rg',
  'web_fetch',
  'knowledge_search',
  'knowledge_create',
  'note_read',
  'note_write',
  'shell',
  'wiki_list',
  'wiki_read',
  'wiki_write',
  'wiki_delete',
  'doc_read',
  'doc_outline',
  'doc_inspect',
  'doc_plan',
  'doc_plan_update',
  'clarify',
  'doc_locate',
  'doc_patch',
  'doc_edit',
  'doc_insert',
  'doc_append',
  'doc_rewrite',
  'doc_diff',
  'doc_verify',
]

export const States = () => (
  <div className="grid w-full max-w-[720px] gap-3">
    {tools.map((tool, index) => (
      <ToolCallCard key={tool.toolCallId} part={tool} initialExpanded={index > 0} shinyTitle shinyIcon />
    ))}
  </div>
)

export const ShinyOpenState = () => (
  <div className="grid w-full max-w-[720px] gap-3">
    <ToolCallCard
      part={{
        type: 'tool',
        toolCallId: 'shiny',
        toolName: 'doc_plan_update',
        status: 'running',
        input: JSON.stringify({ step: '1', status: 'running' }, null, 2),
        display: {
          title: '更新计划：第 1 步',
          detail: '运行中',
          expandable: true,
          variant: 'plan',
        },
      }}
      initialExpanded
      shinyTitle
      shinyIcon
    />
  </div>
)

export const IconMatrix = () => (
  <div className="grid max-w-[760px] grid-cols-[repeat(auto-fit,minmax(180px,1fr))] gap-2">
    {toolNames.map((toolName) => (
      <div
        key={toolName}
        className="flex min-w-0 items-center gap-2 rounded-lg border border-(--kb-border) bg-(--kb-card) px-3 py-2 text-[12px] text-(--on-surface-variant)"
      >
        <ToolIcon toolName={toolName} status="done" size={16} shiny />
        <span className="min-w-0 flex-1 truncate">
          <ShinyText
            text={toolName}
            speed={1.8}
            delay={0.45}
            color="var(--on-surface-variant)"
            shineColor="var(--on-surface)"
            spread={110}
            pauseOnHover
            className="max-w-full truncate align-bottom"
          />
        </span>
      </div>
    ))}
  </div>
)
