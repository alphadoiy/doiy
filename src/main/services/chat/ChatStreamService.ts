import type { App } from 'electron'
import { randomUUID } from 'node:crypto'
import type {
  AgentStreamEventPayloadMap,
  AgentCitation,
  ChatMessage,
  ChatMessagePart,
  ChatMessageToolPart,
  ChatPipelineMode,
  ChatSession,
  ChatStreamEvent,
  ChatStreamEventKind,
  ChatStreamEventPayloadMap,
  ChatToolApproval,
  ChatToolApprovalSubject,
  StartChatStreamInput,
  ToolCallDisplay,
} from '@/shared/ipc'
import type { DoiyApprovalRequest } from '../agent/runtime'
import { loadChatModelSettings } from '../preferences/PreferenceService'
import { getNoteTitle } from '../notes/NoteService'
import { ChatMessageService } from './ChatMessageService'
import { ChatSessionService, DEFAULT_CHAT_SESSION_TITLE } from './ChatSessionService'
import { getLogger } from '../logging/LoggerService'
import { resolvePipeline, type ChatModelMessage } from './pipelines'

export type EmitChatStreamEvent = (event: ChatStreamEvent) => void

const MAX_CONTEXT_MESSAGES = 24
const MAX_LOG_MESSAGE_CHARS = 4000

type AgentToolEventPayload =
  | AgentStreamEventPayloadMap['agent.query.tool.start']
  | AgentStreamEventPayloadMap['agent.query.tool.delta']
  | AgentStreamEventPayloadMap['agent.query.tool.complete']
  | AgentStreamEventPayloadMap['agent.query.tool.error']

type ActiveChatStream = {
  streamId: string
  sessionId: string
  messageId: string
  controller: AbortController
  seq: number
  cancelled: boolean
  clientViewId?: string
  pendingApproval?: PendingChatApproval
}

type PendingChatApproval = {
  approval: ChatToolApproval
  resolve: (decision: { approved: boolean; reason?: string }) => void
  reject: (error: Error) => void
  removeAbortListener: () => void
}

function toSafeError(error: unknown): { code: string; message: string } {
  if (error instanceof Error) {
    return {
      code: 'CHAT_STREAM_FAILED',
      message: error.message,
    }
  }

  return {
    code: 'CHAT_STREAM_FAILED',
    message: 'Unknown stream error',
  }
}

function toModelMessage(message: ChatMessage): ChatModelMessage | null {
  if (message.status !== 'done') {
    return null
  }

  if (message.role !== 'system' && message.role !== 'user' && message.role !== 'assistant') {
    return null
  }

  const content = message.parts
    .map((part) => (part.type === 'text' ? part.text : ''))
    .join('')

  if (!content.trim()) {
    return null
  }

  return {
    role: message.role,
    content,
  }
}

function toLoggableModelMessages(messages: ChatModelMessage[]): Array<{ role: ChatModelMessage['role']; content: string }> {
  return messages.map((message) => {
    const raw = typeof message.content === 'string' ? message.content : JSON.stringify(message.content)
    const content = raw.length > MAX_LOG_MESSAGE_CHARS
      ? `${raw.slice(0, MAX_LOG_MESSAGE_CHARS)}…`
      : raw
    return {
      role: message.role,
      content,
    }
  })
}

function pickLatestUserQuestion(messages: ChatModelMessage[]): string {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const message = messages[i]
    if (message.role !== 'user') continue
    if (typeof message.content === 'string' && message.content.trim()) {
      return message.content.trim()
    }
    return JSON.stringify(message.content)
  }
  return ''
}

function isFirstConversationTurn(messages: ChatModelMessage[]): boolean {
  return messages.filter((message) => message.role === 'user' || message.role === 'assistant').length === 1
}

function deriveSessionTitleFromQuestion(question: string): string {
  const normalized = question
    .replace(/\s+/g, ' ')
    .replace(/^["'“”‘’「」『』]+|["'“”‘’「」『』。.!?！？:：,，;；]+$/g, '')
    .trim()

  if (!normalized) return DEFAULT_CHAT_SESSION_TITLE
  return normalized.length > 18 ? `${normalized.slice(0, 18)}…` : normalized
}

type ParsedToolInput = Record<string, unknown> | null

const READ_ONLY_TOOL_DISPLAY = new Set([
  'read',
  'glob',
  'rg',
  'web_fetch',
  'knowledge_search',
  'memory_search',
  'memory_get',
  'note_read',
  'skill_search',
  'shell_output',
  'wiki_list',
  'wiki_read',
  'doc_read',
  'doc_outline',
  'doc_inspect',
  'doc_diff',
  'doc_verify',
])

const EXPANDABLE_TOOL_DISPLAY = new Set([
  'shell',
  'knowledge_create',
  'memory_write',
  'note_write',
  'skill_create',
  'skill_import_zip',
  'wiki_write',
  'wiki_delete',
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
  'shell_kill',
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

function compact(value: string, max = 92): string {
  const normalized = value.replace(/\s+/g, ' ').trim()
  return normalized.length > max ? `${normalized.slice(0, max - 1)}…` : normalized
}

function stringifyPreview(value: unknown): string {
  if (typeof value === 'string') return compact(value, 1600)
  try {
    const serialized = JSON.stringify(value, null, 2)
    return compact(serialized ?? String(value), 1600)
  } catch {
    return '[unserializable result]'
  }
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

function pickStringFromJson(output: string | undefined, keys: string[]): string | undefined {
  if (!output) return undefined
  try {
    const parsed = JSON.parse(output) as unknown
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return undefined
    return pickString(parsed as Record<string, unknown>, keys)
  } catch {
    return undefined
  }
}

function lookupNoteTitle(noteId: string | undefined): string | undefined {
  if (!noteId) return undefined
  try {
    return getNoteTitle(noteId) ?? undefined
  } catch {
    return undefined
  }
}

function toolStatusDetail(status: ChatMessageToolPart['status']): string | undefined {
  if (status === 'running') return '运行中'
  if (status === 'error') return '失败'
  return undefined
}

function buildToolCallDisplay(part: ChatMessageToolPart): ToolCallDisplay {
  const toolName = normalizeToolName(part.toolName)
  const input = parseToolInput(part.input)

  if (part.phase === 'preparing_approval') {
    return {
      title: `准备确认：${approvalToolLabel(toolName)}`,
      detail: '正在准备确认内容',
      expandable: false,
      variant: 'run',
    }
  }

  if (part.phase === 'preparing_tool') {
    return {
      title: `准备执行：${approvalToolLabel(toolName)}`,
      detail: '正在准备参数',
      expandable: false,
      variant: 'run',
    }
  }

  if (part.phase === 'awaiting_approval' || part.approval?.status === 'pending') {
    return {
      title: `等待确认：${approvalToolLabel(toolName)}`,
      detail: '等待确认',
      expandable: true,
      defaultExpanded: true,
      variant: 'run',
    }
  }

  if (part.phase === 'execution_pending') {
    return {
      title: `准备执行：${approvalToolLabel(toolName)}`,
      detail: '准备执行',
      expandable: false,
      variant: 'run',
    }
  }

  if (part.phase === 'rejected' || part.approval?.status === 'rejected') {
    return {
      title: `${approvalToolLabel(toolName)} 已拒绝`,
      detail: '已拒绝',
      expandable: true,
      defaultExpanded: true,
      variant: 'run',
    }
  }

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
  const id = pickString(input, ['id'])
  const slug = pickString(input, ['slug'])
  const noteTitle = lookupNoteTitle(noteId)
  const outputTitle = pickStringFromJson(part.output, ['title', 'name', 'originalName'])
  const subjectTitle = pickString(part.approvalSubject ?? null, ['title', 'fileName'])
  const title = pickString(input, ['title', 'name']) ?? subjectTitle ?? noteTitle ?? outputTitle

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
    case 'shell_output':
      return { title: `读取命令输出：${compact(pickString(input, ['shellId']) ?? '后台命令')}`, detail: status, expandable, variant: 'run' }
    case 'shell_kill':
      return { title: `终止命令：${compact(pickString(input, ['shellId']) ?? '后台命令')}`, detail: status, expandable: true, variant: 'run' }
    case 'knowledge_search': {
      const count = countFromToolOutput(part.output, 'totalResults')
      return { title: `搜索知识库：${compact(pattern ?? '查询')}`, detail: status ?? (count !== undefined ? `${count} 条结果` : undefined), expandable, variant: 'search' }
    }
    case 'memory_search':
      return { title: `搜索记忆：${compact(pattern ?? '查询')}`, detail: status, expandable, variant: 'search' }
    case 'memory_get':
      return { title: `读取记忆：${compact(id ?? '条目')}`, detail: status, expandable, variant: 'read' }
    case 'skill_activate':
      return { title: `激活 Skill：${compact(pickString(input, ['name']) ?? 'Skill')}`, detail: status, expandable, variant: 'generic' }
    case 'skill_search':
      return { title: `搜索 Skill：${compact(pattern ?? pickString(input, ['query']) ?? '查询')}`, detail: status, expandable, variant: 'search' }
    case 'skill_read_resource':
      return { title: `读取 Skill 参考：${compact(path ?? 'reference')}`, detail: status, expandable, variant: 'read' }
    case 'skill_create':
      return { title: `安装 Skill：${compact(title ?? pickString(input, ['name']) ?? 'Skill')}`, detail: status, expandable: true, variant: 'write' }
    case 'skill_import_zip':
      return { title: `导入 Skill ZIP：${compact(path ?? pickString(input, ['zipPath']) ?? 'ZIP')}`, detail: status, expandable: true, variant: 'write' }
    case 'note_write_prepare':
      return { title: `准备写入笔记：${compact(title ?? noteTitle ?? noteId ?? '未命名')}`, detail: status, expandable: false, variant: 'write' }
    case 'knowledge_create_prepare':
      return { title: `准备创建知识：${compact(title ?? path ?? '文档')}`, detail: status, expandable: false, variant: 'write' }
    case 'knowledge_create':
      return { title: `创建知识：${compact(title ?? path ?? '文档')}`, detail: status, expandable: false, variant: 'write' }
    case 'memory_write':
      return { title: `写入记忆：${compact(title ?? '记忆')}`, detail: status, expandable: true, variant: 'write' }
    case 'note_read':
      return { title: noteId ? `读取笔记：${compact(noteTitle ?? outputTitle ?? title ?? noteId)}` : '列出笔记', detail: status, expandable, variant: 'read' }
    case 'note_write':
      return { title: `写入笔记：${compact(title ?? noteTitle ?? noteId ?? '笔记')}`, detail: status, expandable: false, variant: 'write' }
    case 'wiki_list':
      return { title: '列出 Wiki 页面', detail: status, expandable, variant: 'read' }
    case 'wiki_read':
      return { title: `读取 Wiki：${compact(slug ?? '页面')}`, detail: status, expandable, variant: 'read' }
    case 'wiki_write':
      return { title: `写入 Wiki：${compact(slug ?? title ?? '页面')}`, detail: status, expandable: true, variant: 'write' }
    case 'wiki_delete':
      return { title: `删除 Wiki：${compact(slug ?? '页面')}`, detail: status, expandable: true, variant: 'write' }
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

function approvalToolLabel(toolName: string): string {
  switch (toolName) {
    case 'note_write_prepare':
      return '准备写入笔记'
    case 'knowledge_create_prepare':
      return '准备创建知识库文档'
    case 'note_write':
      return '写入笔记'
    case 'knowledge_create':
      return '创建知识库文档'
    case 'memory_search':
      return '搜索记忆'
    case 'memory_get':
      return '读取记忆'
    case 'memory_write':
      return '写入记忆'
    case 'skill_search':
      return '搜索 Skill'
    case 'skill_create':
      return '安装 Skill'
    case 'skill_import_zip':
      return '导入 Skill ZIP'
    case 'shell':
      return '执行命令'
    case 'shell_output':
      return '读取命令输出'
    case 'shell_kill':
      return '终止命令'
    case 'wiki_write':
      return '写入 Wiki 页面'
    case 'wiki_delete':
      return '删除 Wiki 页面'
    default:
      return toolName || '工具调用'
  }
}

function upsertToolPart(
  parts: ChatMessagePart[],
  nextPart: ChatMessageToolPart,
): ChatMessagePart[] {
  const next = [...parts]
  const targetIndex = next.findIndex(
    (part): part is ChatMessageToolPart =>
      part.type === 'tool' && part.toolCallId === nextPart.toolCallId,
  )
  if (targetIndex >= 0) {
    const existing = next[targetIndex] as ChatMessageToolPart
    next[targetIndex] = {
      ...existing,
      ...nextPart,
      input: nextPart.input ?? existing.input,
      output: nextPart.output ?? existing.output,
      display: nextPart.display ?? existing.display,
      approval: nextPart.approval ?? existing.approval,
      approvalSubject: nextPart.approvalSubject ?? existing.approvalSubject,
      phase: nextPart.phase ?? existing.phase,
    }
    return next
  }
  next.push(nextPart)
  return next
}

function readAgentToolPayload(payload: AgentToolEventPayload): {
  toolCallId: string
  toolName: string
  input?: string
  output?: string
  errorMessage?: string
  approval?: ChatToolApproval
  state?: string
} | null {
  const toolCallId = payload.toolCallId
  const toolName = payload.toolName
  if (!toolCallId || !toolName) return null
  const input = payload.inputPreview
  const output = 'outputPreview' in payload ? payload.outputPreview : undefined
  const errorMessage = 'error' in payload ? payload.error.message : undefined
  const state = typeof payload.state === 'string' ? payload.state : undefined
  return { toolCallId, toolName, input, output, errorMessage, state }
}

function toChatToolApproval(request: DoiyApprovalRequest): ChatToolApproval {
  return {
    approvalId: request.id,
    reason: request.reason,
    riskLevel: request.riskLevel,
    status: 'pending',
    toolCallId: request.toolCall?.id ?? request.id,
    toolName: request.toolCall?.name ?? 'approval_required',
  }
}

function pickApprovalSubject(toolName: string, args: unknown): ChatToolApprovalSubject | undefined {
  const normalized = normalizeToolName(toolName)
  if (!args || typeof args !== 'object' || Array.isArray(args)) return undefined
  const input = args as Record<string, unknown>
  if (normalized === 'shell') {
    const subject: ChatToolApprovalSubject = {}
    for (const key of ['command', 'cwd', 'runInBackground', 'timeoutMs'] as const) {
      const value = input[key]
      if (typeof value === 'string' && value.trim()) subject[key] = value.trim()
      if (typeof value === 'number' || typeof value === 'boolean') subject[key] = String(value)
    }
    return Object.keys(subject).length > 0 ? subject : undefined
  }

  if (normalized !== 'note_write_prepare' && normalized !== 'knowledge_create_prepare') return undefined
  const subject: ChatToolApprovalSubject = {}
  for (const key of ['action', 'contentScope', 'fileName', 'folderId', 'intent', 'noteId', 'title'] as const) {
    const value = input[key]
    if (typeof value === 'string' && value.trim()) subject[key] = value.trim()
    if (typeof value === 'number' || typeof value === 'boolean') subject[key] = String(value)
  }
  if (normalized === 'note_write_prepare' && subject.noteId && !subject.title) {
    const noteTitle = lookupNoteTitle(subject.noteId)
    if (noteTitle) subject.title = noteTitle
  }
  return Object.keys(subject).length > 0 ? subject : undefined
}

function toCitationPart(citation: AgentCitation): Extract<ChatMessagePart, { type: 'citation' }> {
  const title = citation.documentName ?? citation.documentId
  return {
    type: 'citation',
    title,
    documentId: citation.documentId,
    documentName: citation.documentName,
    startOffset: citation.startOffset,
    endOffset: citation.endOffset,
    offsetScope: citation.offsetScope,
    page: citation.page,
    paragraph: citation.paragraph,
    quote: citation.quote,
  }
}

export class ChatStreamService {
  private readonly sessionService = new ChatSessionService()
  private readonly messageService = new ChatMessageService()
  private readonly activeStreams = new Map<string, ActiveChatStream>()
  private readonly logger = getLogger('chat.stream')

  constructor(
    private readonly app: App,
    private readonly emitEvent: EmitChatStreamEvent,
  ) {}

  private emit<K extends ChatStreamEventKind>(
    active: ActiveChatStream,
    kind: K,
    stage: ChatStreamEvent['stage'],
    payload: ChatStreamEventPayloadMap[K],
  ): void {
    if (active.cancelled && kind !== 'chat.stream.cancelled') {
      return
    }

    active.seq += 1
    const event: ChatStreamEvent<K> = {
      eventId: randomUUID(),
      streamId: active.streamId,
      sessionId: active.sessionId,
      messageId: active.messageId,
      seq: active.seq,
      stage,
      kind,
      version: 1,
      timestamp: Date.now(),
      clientViewId: active.clientViewId,
      payload,
    }

    this.emitEvent(event)
  }

  private ensureSession(sessionId?: string): ChatSession {
    if (!sessionId) {
      return this.sessionService.createSession()
    }

    const existing = this.sessionService.getSession(sessionId)
    if (existing) return existing

    return this.sessionService.createSession()
  }

  private applyToolPart(
    active: ActiveChatStream,
    toolPart: ChatMessageToolPart,
    options?: { emit?: boolean },
  ): ChatMessageToolPart | null {
    const message = this.messageService.getMessage(active.messageId)
    if (!message) return null
    const existing = message.parts.find(
      (part): part is ChatMessageToolPart =>
        part.type === 'tool' && part.toolCallId === toolPart.toolCallId,
    )
    const mergedToolPart: ChatMessageToolPart = {
      ...existing,
      ...toolPart,
      input: toolPart.input ?? existing?.input,
      output: toolPart.output ?? existing?.output,
      approval: toolPart.approval ?? existing?.approval,
      approvalSubject: toolPart.approvalSubject ?? existing?.approvalSubject,
      phase: toolPart.phase ?? existing?.phase,
    }
    mergedToolPart.display = buildToolCallDisplay(mergedToolPart)

    const nextParts = upsertToolPart(message.parts, mergedToolPart)
    this.messageService.updateMessageParts(active.messageId, nextParts, 'streaming')
    if (options?.emit === false) return mergedToolPart
    this.emit(active, 'chat.stream.tool', 'update', {
      toolCallId: mergedToolPart.toolCallId,
      toolName: mergedToolPart.toolName,
      status: mergedToolPart.status,
      phase: mergedToolPart.phase,
      input: mergedToolPart.input,
      output: mergedToolPart.output,
      display: mergedToolPart.display,
      approval: mergedToolPart.approval,
      approvalSubject: mergedToolPart.approvalSubject,
    })
    return mergedToolPart
  }

  private emitApproval(active: ActiveChatStream, approval: ChatToolApproval, part: ChatMessageToolPart, inputPreview?: string): void {
    this.emit(active, 'chat.stream.approval', 'update', {
      approval,
      approvalSubject: part.approvalSubject,
      display: part.display,
      phase: part.phase,
      inputPreview,
      status: part.status,
    })
  }

  private requestToolApproval(active: ActiveChatStream, request: DoiyApprovalRequest): Promise<{ approved: boolean; reason?: string }> {
    if (!request.toolCall) {
      return Promise.reject(new Error('AGENT_APPROVAL_INVALID: Approval request is missing a tool call.'))
    }
    if (active.pendingApproval) {
      return Promise.reject(new Error('AGENT_APPROVAL_CONFLICT: Another tool approval is already pending.'))
    }

    const approval = toChatToolApproval(request)
    const inputPreview = stringifyPreview(request.toolCall.arguments)
    const approvalSubject = pickApprovalSubject(request.toolCall.name, request.toolCall.arguments)
    const part = this.applyToolPart(active, {
      type: 'tool',
      approval,
      approvalSubject,
      phase: 'awaiting_approval',
      input: inputPreview,
      status: 'done',
      toolCallId: request.toolCall.id,
      toolName: request.toolCall.name,
    }, { emit: false })
    if (part) this.emitApproval(active, approval, part, inputPreview)

    return new Promise((resolve, reject) => {
      const onAbort = () => {
        if (active.pendingApproval?.approval.approvalId !== request.id) return
        const pending = active.pendingApproval
        active.pendingApproval = undefined
        pending.removeAbortListener()
        reject(new Error('AGENT_APPROVAL_CANCELLED: Approval was cancelled.'))
      }
      active.controller.signal.addEventListener('abort', onAbort, { once: true })
      active.pendingApproval = {
        approval,
        reject,
        removeAbortListener: () => active.controller.signal.removeEventListener('abort', onAbort),
        resolve,
      }
    })
  }

  respondToolApproval(input: {
    streamId: string
    approvalId: string
    toolCallId: string
    approved: boolean
    reason?: string
  }): boolean {
    const active = this.activeStreams.get(input.streamId)
    if (!active?.pendingApproval) return false
    const pending = active.pendingApproval
    if (
      pending.approval.approvalId !== input.approvalId
      || pending.approval.toolCallId !== input.toolCallId
    ) {
      return false
    }

    active.pendingApproval = undefined
    pending.removeAbortListener()

    const approval: ChatToolApproval = {
      ...pending.approval,
      status: input.approved ? 'approved' : 'rejected',
    }
    const part = this.applyToolPart(active, {
      type: 'tool',
      approval,
      output: input.approved ? undefined : (input.reason?.trim() || '已拒绝执行工具。'),
      phase: input.approved ? 'execution_pending' : 'rejected',
      status: 'done',
      toolCallId: pending.approval.toolCallId,
      toolName: pending.approval.toolName,
    }, { emit: false })
    if (part) this.emitApproval(active, approval, part)
    pending.resolve({
      approved: input.approved,
      reason: input.reason,
    })
    return true
  }

  private buildContextMessages(sessionId: string): ChatModelMessage[] {
    const persistedMessages = this.messageService.listMessages(sessionId)
    const modelMessages = persistedMessages
      .map(toModelMessage)
      .filter((message): message is ChatModelMessage => message !== null)

    const systemMessages = modelMessages.filter((message) => message.role === 'system')
    const conversationMessages = modelMessages.filter((message) => message.role !== 'system')
    const trimmedConversation = conversationMessages.slice(-MAX_CONTEXT_MESSAGES)

    return [...systemMessages, ...trimmedConversation]
  }

  private maybeUpdateFirstTurnTitle(
    active: ActiveChatStream,
    sessionId: string,
    contextMessages: ChatModelMessage[],
  ): void {
    if (!isFirstConversationTurn(contextMessages)) return

    const currentSession = this.sessionService.getSession(sessionId)
    if (!currentSession || currentSession.titleSource !== 'auto') return
    if (currentSession.title.trim() !== DEFAULT_CHAT_SESSION_TITLE) return

    const question = pickLatestUserQuestion(contextMessages)
    if (!question) return

    const updatedSession = this.sessionService.updateAutoTitle(sessionId, deriveSessionTitleFromQuestion(question))
    if (!updatedSession || active.cancelled) return

    this.emit(active, 'chat.session.updated', 'update', {
      session: updatedSession,
    })
  }

  async startStream(input: StartChatStreamInput): Promise<{
    streamId: string
    session: ChatSession
    userMessage: ChatMessage
    assistantMessage: ChatMessage
  }> {
    const message = input.message.trim()
    if (!message) {
      throw new Error('Message is required.')
    }

    const requestedModel = input.model?.trim() || loadChatModelSettings(this.app).model
    if (!requestedModel) {
      throw new Error('聊天模型未配置，请先到设置页填写模型 ID。')
    }

    const session = this.ensureSession(input.sessionId)
    const now = Date.now()

    const userMessage = this.messageService.createMessage({
      sessionId: session.id,
      role: 'user',
      parts: [{ type: 'text', text: message }],
      status: 'done',
    })

    const contextMessages = this.buildContextMessages(session.id)

    const assistantMessage = this.messageService.createMessage({
      sessionId: session.id,
      role: 'assistant',
      parts: [{ type: 'text', text: '' }],
      status: 'streaming',
    })

    this.sessionService.touchSession(session.id, now)

    const streamId = randomUUID()
    const active: ActiveChatStream = {
      streamId,
      sessionId: session.id,
      messageId: assistantMessage.id,
      controller: new AbortController(),
      seq: 0,
      cancelled: false,
      clientViewId: input.clientViewId,
    }

    this.activeStreams.set(streamId, active)
    this.logger.info({
      streamId,
      sessionId: session.id,
      model: requestedModel,
      mode: input.mode ?? 'default',
      wikiWriteback: input.wikiWriteback !== false,
      messageLength: message.length,
      clientViewId: input.clientViewId,
    }, 'stream started')

    this.emit(active, 'chat.stream.started', 'start', {
      session,
      userMessage,
      assistantMessage,
    })

    const mode: ChatPipelineMode = input.mode ?? 'default'
    const wikiWriteback = input.wikiWriteback !== false
    void this.runModelStream(active, session.id, contextMessages, requestedModel, mode, wikiWriteback, input.selectedSkillIds)

    return {
      streamId,
      session,
      userMessage,
      assistantMessage,
    }
  }

  cancelStream(streamId: string): boolean {
    const active = this.activeStreams.get(streamId)
    if (!active) {
      return false
    }

    if (active.cancelled) {
      return true
    }

    active.cancelled = true
    const cancelledMessage = this.messageService.markCancelled(active.messageId)
    if (cancelledMessage) {
      this.sessionService.touchSession(active.sessionId)
      this.emit(active, 'chat.stream.cancelled', 'complete', {
        message: cancelledMessage,
      })
    }

    this.activeStreams.delete(streamId)
    if (active.pendingApproval) {
      active.pendingApproval.removeAbortListener()
      active.pendingApproval.reject(new Error('AGENT_APPROVAL_CANCELLED: Stream was cancelled.'))
      active.pendingApproval = undefined
    }
    active.controller.abort('user_cancelled')
    return true
  }

  private async runModelStream(
    active: ActiveChatStream,
    sessionId: string,
    contextMessages: ChatModelMessage[],
    requestedModel: string,
    mode: ChatPipelineMode,
    wikiWriteback: boolean,
    selectedSkillIds?: string[],
  ): Promise<void> {
    try {
      const modelId = requestedModel
      const question = pickLatestUserQuestion(contextMessages)
      this.logger.info({
        streamId: active.streamId,
        sessionId,
        model: modelId,
        mode,
        wikiWriteback,
        messageCount: contextMessages.length,
        messages: toLoggableModelMessages(contextMessages),
      }, 'model request')
      const runId = `chat:${active.streamId}`

      const pipeline = resolvePipeline(mode)
      const result = await pipeline.execute({
        question,
        contextMessages,
        modelId,
        runId,
        selectedSkillIds,
        wikiWriteback,
        abortSignal: active.controller.signal,
        onEvent: (event) => {
          if (active.cancelled) return
          if (event.kind === 'agent.query.delta') {
            const delta = String(event.payload.delta ?? '')
            if (!delta) return
            this.messageService.appendTextDelta(active.messageId, delta, 'text')
            this.emit(active, 'chat.stream.delta', 'update', {
              partType: 'text',
              delta,
            })
            return
          }
          if (
            event.kind === 'agent.query.tool.start'
            || event.kind === 'agent.query.tool.delta'
            || event.kind === 'agent.query.tool.complete'
            || event.kind === 'agent.query.tool.error'
          ) {
            this.logger.debug({
              streamId: active.streamId,
              sessionId,
              kind: event.kind,
              payload: event.payload,
            }, 'tool event')
            const parsed = readAgentToolPayload(event.payload)
            if (!parsed) return
            if (event.kind === 'agent.query.tool.start' || event.kind === 'agent.query.tool.delta') {
              const isExecuting = parsed.state === 'execution-started'
              const phase = parsed.state === 'approval-preparing'
                ? 'preparing_approval'
                : isExecuting
                  ? 'executing'
                  : 'preparing_tool'
              this.applyToolPart(active, {
                type: 'tool',
                toolCallId: parsed.toolCallId,
                toolName: parsed.toolName,
                phase,
                status: isExecuting ? 'running' : 'done',
                input: parsed.input,
                approval: parsed.approval,
              })
              return
            }
            if (event.kind === 'agent.query.tool.complete') {
              this.applyToolPart(active, {
                type: 'tool',
                toolCallId: parsed.toolCallId,
                toolName: parsed.toolName,
                phase: 'completed',
                status: 'done',
                input: parsed.input,
                output: parsed.output,
                approval: parsed.approval,
              })
              return
            }
            if (event.kind === 'agent.query.tool.error') {
              this.applyToolPart(active, {
                type: 'tool',
                toolCallId: parsed.toolCallId,
                toolName: parsed.toolName,
                phase: 'failed',
                status: 'error',
                input: parsed.input,
                output: parsed.errorMessage ?? 'Tool failed',
                approval: parsed.approval,
              })
            }
          }
        },
        onApprovalRequired: (request) => this.requestToolApproval(active, request),
      })

      if (active.cancelled) {
        return
      }

      this.emit(active, 'chat.stream.meta', 'update', {
        model: modelId,
      })

      const current = this.messageService.getMessage(active.messageId)
      const hasTextContent = Boolean(
        current?.parts.some((part) => (part.type === 'text' || part.type === 'thinking') && part.text.trim()),
      )
      const normalizedAnswer = result.answer.trim()
      const toolParts = (current?.parts ?? []).filter((part): part is ChatMessageToolPart => part.type === 'tool')
      const toolOnlySummary = (() => {
        if (normalizedAnswer || toolParts.length === 0) return ''
        const lastTool = toolParts[toolParts.length - 1]
        if (lastTool.status === 'error') {
          return `工具 ${lastTool.toolName} 调用失败：${lastTool.output ?? '请展开工具卡片查看详情。'}`
        }
        return `已完成工具 ${lastTool.toolName} 调用。`
      })()

      if (!hasTextContent && (normalizedAnswer || toolOnlySummary)) {
        const visibleText = normalizedAnswer ? result.answer : toolOnlySummary
        const preservedParts = (current?.parts ?? []).filter((part) =>
          part.type !== 'text' || part.text.trim(),
        )
        this.messageService.updateMessageParts(active.messageId, [...preservedParts, { type: 'text', text: visibleText }], 'streaming')
        this.emit(active, 'chat.stream.delta', 'update', {
          partType: 'text',
          delta: visibleText,
          fullText: visibleText,
        })
      }

      if (Array.isArray(result.citations) && result.citations.length > 0) {
        const latestMessage = this.messageService.getMessage(active.messageId)
        if (latestMessage) {
          const nonCitationParts = latestMessage.parts.filter((part) => part.type !== 'citation')
          const citationParts = result.citations.slice(0, 8).map(toCitationPart)
          this.messageService.updateMessageParts(active.messageId, [...nonCitationParts, ...citationParts], 'streaming')
        }
      }

      const finalMessage = this.messageService.markDone(active.messageId)
      if (!finalMessage) {
        throw new Error('Assistant message not found after stream.')
      }

      this.maybeUpdateFirstTurnTitle(active, sessionId, contextMessages)
      this.sessionService.touchSession(sessionId)
      this.emit(active, 'chat.stream.completed', 'complete', {
        message: finalMessage,
        finishReason: 'stop',
      })
    } catch (error) {
      if (active.controller.signal.aborted) {
        this.logger.info({
          streamId: active.streamId,
          sessionId,
          reason: String(active.controller.signal.reason ?? 'aborted'),
        }, 'stream aborted')
        if (!active.cancelled) {
          active.cancelled = true
        }
        const cancelledMessage = this.messageService.markCancelled(active.messageId)
        if (cancelledMessage && this.activeStreams.has(active.streamId)) {
          this.emit(active, 'chat.stream.cancelled', 'complete', {
            message: cancelledMessage,
          })
        }
      } else {
        const safeError = toSafeError(error)
        this.logger.error({
          streamId: active.streamId,
          sessionId,
          errorCode: safeError.code,
          errorMessage: safeError.message,
        }, 'stream failed')
        const errorMessage = this.messageService.markError(active.messageId, safeError.code, safeError.message)

        if (errorMessage) {
          this.emit(active, 'chat.stream.error', 'complete', {
            message: errorMessage,
            error: {
              code: safeError.code,
              message: safeError.message,
            },
          })
        }
      }
    } finally {
      this.activeStreams.delete(active.streamId)
    }
  }
}
