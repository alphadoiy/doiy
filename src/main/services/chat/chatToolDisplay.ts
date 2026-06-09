import type { ChatMessageToolPart, ToolCallDisplay } from '@/shared/ipc'
import { getNote } from '../notes/NoteService'

type ParsedToolInput = Record<string, unknown> | null

const READ_ONLY_TOOL_DISPLAY = new Set([
  'read',
  'glob',
  'rg',
  'web_fetch',
  'knowledge_search',
  'note_read',
  'wiki_list',
  'wiki_read',
  'skill_list',
  'skill_read',
  'skill_use',
  'archive_inspect',
  'doc_read',
  'doc_outline',
  'doc_inspect',
  'doc_diff',
  'doc_verify',
])

const EXPANDABLE_TOOL_DISPLAY = new Set([
  'shell',
  'knowledge_create',
  'note_write',
  'wiki_write',
  'wiki_delete',
  'skill_create',
  'skill_update',
  'skill_toggle',
  'skill_import_zip',
  'skill_install_from_url',
  'skill_action_run',
  'resource_download',
  'doc_plan',
  'doc_plan_update',
  'doiy_plan',
  'doiy_plan_update',
  'clarify',
  'doc_locate',
  'doc_patch',
  'doc_edit',
  'doc_insert',
  'doc_append',
  'doc_rewrite',
])

function normalizeToolName(toolName: string): string {
  return toolName.trim().toLowerCase().replace(/-/g, '_')
}

function parseToolInput(input?: string): ParsedToolInput {
  if (!input) return null
  try {
    const parsed = JSON.parse(input) as unknown
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? parsed as Record<string, unknown>
      : null
  } catch {
    return null
  }
}

function pickString(input: ParsedToolInput, keys: string[]): string | undefined {
  if (!input) return undefined
  for (const key of keys) {
    const value = input[key]
    if (typeof value === 'string' && value.trim()) return value.trim()
    if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  }
  return undefined
}

function pickStringFromJsonLikeText(value: string | undefined, keys: string[]): string | undefined {
  if (!value) return undefined
  for (const key of keys) {
    const match = value.match(new RegExp(`"${key}"\\s*:\\s*"([^"]+)"`))
    if (match?.[1]?.trim()) return match[1].trim()
  }
  return undefined
}

function pickMarkdownTitle(value: string | undefined): string | undefined {
  if (!value) return undefined
  const match = value.match(/^\s*#\s+(.+)$/m)
  return match?.[1]?.trim()
}

function resolveNoteTitle(noteId: string | undefined): string | undefined {
  if (!noteId) return undefined
  try {
    const note = getNote(noteId)
    return note?.title?.trim() || undefined
  } catch {
    return undefined
  }
}

function compact(value: string, max = 92): string {
  const normalized = value.replace(/\s+/g, ' ').trim()
  return normalized.length > max ? `${normalized.slice(0, max - 1)}…` : normalized
}

function countFromToolOutput(output: string | undefined, key: string): number | undefined {
  if (!output) return undefined
  try {
    const parsed = JSON.parse(output) as unknown
    if (!parsed || typeof parsed !== 'object') return undefined
    const value = (parsed as Record<string, unknown>)[key]
    if (Array.isArray(value)) return value.length
    if (typeof value === 'number') return value
  } catch {
    return undefined
  }
  return undefined
}

function toolStatusDetail(status: ChatMessageToolPart['status']): string | undefined {
  if (status === 'running') return '运行中'
  if (status === 'error') return '失败'
  return undefined
}

export function buildToolCallDisplay(part: ChatMessageToolPart): ToolCallDisplay {
  if (part.approval?.status === 'pending' || part.approval?.status === 'rejected') {
    return {
      title: '等待工具授权',
      detail: part.approval.status === 'rejected' ? '已拒绝' : '等待授权',
      expandable: true,
      defaultExpanded: true,
      variant: 'run',
    }
  }

  const toolName = normalizeToolName(part.toolName)
  const input = parseToolInput(part.input)
  const output = parseToolInput(part.output)
  const status = toolStatusDetail(part.status)
  const expandable = EXPANDABLE_TOOL_DISPLAY.has(toolName)
    || part.status === 'error'
    || (!READ_ONLY_TOOL_DISPLAY.has(toolName) && Boolean(part.input || part.output))

  const path = pickString(input, ['path', 'filePath', 'targetPath'])
  const rootPath = pickString(input, ['rootPath', 'cwd'])
  const pattern = pickString(input, ['pattern', 'query'])
  const command = pickString(input, ['command'])
  const url = pickString(input, ['url'])
  const noteId = pickString(input, ['noteId'])
  const slug = pickString(input, ['slug', 'skill'])
  const actionId = pickString(input, ['actionId'])
  const title = pickString(input, ['title', 'name'])
  const outputTitle = pickString(output, ['title', 'name', 'originalName'])
    ?? pickStringFromJsonLikeText(part.output, ['title', 'name', 'originalName'])
  const markdownTitle = pickMarkdownTitle(part.output) ?? pickMarkdownTitle(pickString(input, ['content']))

  switch (toolName) {
    case 'read': {
      const startLine = pickString(input, ['startLine'])
      const endLine = pickString(input, ['endLine'])
      const range = startLine ? `:${startLine}${endLine ? `-${endLine}` : ''}` : ''
      return { title: `读取 ${compact(path ?? '文件')}${range}`, detail: status, expandable, variant: 'read' }
    }
    case 'glob': {
      const count = countFromToolOutput(part.output, 'files')
      return {
        title: `查找 ${compact(pattern ?? '文件')}`,
        detail: status ?? (count !== undefined ? `${count} 个结果` : rootPath ? compact(rootPath, 48) : undefined),
        expandable,
        variant: 'search',
      }
    }
    case 'rg': {
      const count = countFromToolOutput(part.output, 'matches')
      return {
        title: `搜索 ${compact(pattern ?? '内容')}`,
        detail: status ?? (count !== undefined ? `${count} 处匹配` : rootPath ? compact(rootPath, 48) : undefined),
        expandable,
        variant: 'search',
      }
    }
    case 'web_fetch':
      return { title: `获取 ${compact(url ?? '网页')}`, detail: status, expandable, variant: 'web' }
    case 'shell':
      return { title: `运行 ${compact(command ?? '命令')}`, detail: status, expandable: true, defaultExpanded: part.status === 'error', variant: 'run' }
    case 'knowledge_search': {
      const count = countFromToolOutput(part.output, 'totalResults')
      return { title: `搜索知识库：${compact(pattern ?? '查询')}`, detail: status ?? (count !== undefined ? `${count} 条结果` : undefined), expandable, variant: 'search' }
    }
    case 'knowledge_create':
      return { title: `创建知识：${compact(outputTitle ?? title ?? path ?? '文档')}`, detail: status, expandable: true, variant: 'write' }
    case 'note_read':
      return { title: noteId ? `读取笔记：${compact(outputTitle ?? resolveNoteTitle(noteId) ?? noteId)}` : '列出笔记', detail: status, expandable, variant: 'read' }
    case 'note_write':
      return { title: `写入笔记：${compact(outputTitle ?? title ?? resolveNoteTitle(noteId) ?? noteId ?? '未命名')}`, detail: status, expandable: true, variant: 'write' }
    case 'wiki_list':
      return { title: '列出 Wiki 页面', detail: status, expandable, variant: 'read' }
    case 'wiki_read':
      return { title: `读取 Wiki：${compact(markdownTitle ?? outputTitle ?? slug ?? '页面')}`, detail: status, expandable, variant: 'read' }
    case 'wiki_write':
      return { title: `写入 Wiki：${compact(markdownTitle ?? outputTitle ?? title ?? slug ?? '页面')}`, detail: status, expandable: true, variant: 'write' }
    case 'wiki_delete':
      return { title: `删除 Wiki：${compact(slug ?? '页面')}`, detail: status, expandable: true, variant: 'write' }
    case 'skill_list':
      return { title: '列出 Skills', detail: status, expandable, variant: 'read' }
    case 'skill_read':
      return { title: `读取 Skill：${compact(slug ?? title ?? 'Skill')}`, detail: status, expandable, variant: 'read' }
    case 'skill_use':
      return { title: `使用 Skill：${compact(slug ?? title ?? 'Skill')}`, detail: status, expandable, variant: 'read' }
    case 'skill_create':
      return { title: `创建 Skill：${compact(outputTitle ?? title ?? '新 Skill')}`, detail: status, expandable: true, variant: 'write' }
    case 'skill_update':
      return { title: `更新 Skill：${compact(outputTitle ?? title ?? slug ?? 'Skill')}`, detail: status, expandable: true, variant: 'write' }
    case 'skill_toggle':
      return { title: `开关 Skill：${compact(outputTitle ?? title ?? slug ?? 'Skill')}`, detail: status, expandable: true, variant: 'write' }
    case 'skill_import_zip':
      return { title: '导入 Skill Zip', detail: status, expandable: true, variant: 'write' }
    case 'skill_install_from_url':
      return { title: '从 URL 安装 Skill', detail: status, expandable: true, variant: 'write' }
    case 'skill_action_run':
      return {
        title: `运行 Skill 动作：${compact([slug, actionId].filter(Boolean).join(' / ') || 'Action')}`,
        detail: status,
        expandable: true,
        defaultExpanded: part.status === 'error',
        variant: 'run',
      }
    case 'resource_download':
      return { title: `下载资源：${compact(url ?? title ?? '文件')}`, detail: status, expandable: true, variant: 'web' }
    case 'archive_inspect':
      return { title: `解析归档：${compact(path ?? title ?? 'zip')}`, detail: status, expandable, variant: 'read' }
    case 'doc_plan':
    case 'doiy_plan':
      return { title: '制定编辑计划', detail: status, expandable: true, variant: 'plan' }
    case 'doc_plan_update':
    case 'doiy_plan_update': {
      const step = pickString(input, ['step', 'stepIndex', 'index', 'stepId'])
      const nextStatus = pickString(input, ['status'])
      return { title: `更新计划${step ? `：第 ${step} 步` : ''}`, detail: status ?? nextStatus, expandable: true, variant: 'plan' }
    }
    case 'clarify':
      return { title: '请求澄清', detail: status, expandable: true, variant: 'plan' }
    case 'approval_required':
      return {
        title: '等待工具授权',
        detail: part.approval?.status === 'approved'
          ? '已授权'
          : part.approval?.status === 'rejected'
            ? '已拒绝'
            : status ?? '等待授权',
        expandable: true,
        defaultExpanded: true,
        variant: 'run',
      }
    case 'doc_read':
      return { title: '读取当前文档', detail: status, expandable, variant: 'read' }
    case 'doc_outline':
      return { title: '读取文档大纲', detail: status, expandable, variant: 'read' }
    case 'doc_inspect':
      return { title: '检查文档结构', detail: status, expandable, variant: 'read' }
    case 'doc_locate':
      return { title: `定位内容：${compact(pattern ?? title ?? '文档片段')}`, detail: status, expandable: true, variant: 'search' }
    case 'doc_patch':
    case 'doc_edit':
      return { title: `编辑文档${path ? `：${compact(path)}` : ''}`, detail: status, expandable: true, variant: 'write' }
    case 'doc_insert':
      return { title: '插入内容', detail: status, expandable: true, variant: 'write' }
    case 'doc_append':
      return { title: '追加内容', detail: status, expandable: true, variant: 'write' }
    case 'doc_rewrite':
      return { title: '重写内容', detail: status, expandable: true, variant: 'write' }
    case 'doc_diff':
      return { title: '生成修改差异', detail: status, expandable, variant: 'read' }
    case 'doc_verify':
      return { title: '验证修改结果', detail: status, expandable, variant: 'read' }
    default:
      return { title: part.toolName, detail: status, expandable, variant: 'generic' }
  }
}
