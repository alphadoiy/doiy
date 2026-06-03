import type { App } from 'electron'
import { randomUUID } from 'node:crypto'
import type {
  AgentStreamEventPayloadMap,
  AgentCitation,
  ArtifactRef,
  ChatMessage,
  ChatMessagePart,
  ChatMessageToolPart,
  ChatPipelineMode,
  ChatSession,
  ChatStreamEvent,
  ChatStreamEventKind,
  ChatStreamEventPayloadMap,
  ChatToolApproval,
  StartChatStreamInput,
  ToolCallDisplay,
} from '@/shared/ipc'
import { stringifyPreview, truncateText } from '@/shared/textPreview'
import type { DoiyApprovalRequest } from '../agent/runtime'
import { loadChatModelSettings } from '../preferences/PreferenceService'
import { ChatMessageService } from './ChatMessageService'
import { ChatSessionService, DEFAULT_CHAT_SESSION_TITLE } from './ChatSessionService'
import { getLogger } from '../logging/LoggerService'
import { resolvePipeline, type ChatModelMessage } from './pipelines'
import { AgentApprovalPausedError } from '../agent/AgentQueryEngine'
import type { DoiyActivatedSkillContext, DoiyAgentState } from '../agent/runtime'
import { getNote } from '../notes/NoteService'
import { buildSkillContextPrompt } from '../skills'
import { classifyChatStreamError } from './streamErrorPolicy'
import { ChatDebugLogService } from './ChatDebugLogService'
import {
  failIncompleteToolParts,
  isIncompleteToolPart,
  lastNonEmptyMessagePart,
  shouldSuppressBoundaryTextDelta,
} from './chatStreamIntegrityPolicy'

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
  paused?: boolean
  clientViewId?: string
  pendingApproval?: PendingChatApproval
  debugLogPath?: string
}

type PendingChatApproval = {
  approval: ChatToolApproval
  request: DoiyApprovalRequest
  state: DoiyAgentState
  resume: {
    contextMessages: ChatModelMessage[]
    mode: ChatPipelineMode
    requestedModel: string
    sessionId: string
    systemPromptAppend?: string
    thinkingEnabled?: boolean
    wikiWriteback: boolean
  }
}

function selectedSkillsToActivated(skills?: Array<{ slug: string; name: string; description?: string }>): DoiyActivatedSkillContext[] {
  const now = Date.now()
  return (skills ?? [])
    .filter((skill) => skill.slug.trim() && skill.name.trim())
    .map((skill) => ({
      slug: skill.slug.trim(),
      name: skill.name.trim(),
      description: skill.description?.trim() || undefined,
      activatedAt: now,
    }))
}

function hasTextPart(parts: ChatMessagePart[]): boolean {
  return parts.some((part) => (part.type === 'text' || part.type === 'thinking') && part.text.trim())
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

function createUserMessageParts(input: StartChatStreamInput, message: string): ChatMessagePart[] {
  const parts: ChatMessagePart[] = [{ type: 'text', text: message }]
  if (input.inputDocument) {
    parts.push({ type: 'input_document', document: input.inputDocument })
  }
  return parts
}

function toLoggableModelMessages(messages: ChatModelMessage[]): Array<{ role: ChatModelMessage['role']; content: string }> {
  return messages.map((message) => {
    const raw = typeof message.content === 'string' ? message.content : stringifyPreview(message.content, MAX_LOG_MESSAGE_CHARS)
    const content = truncateText(raw, MAX_LOG_MESSAGE_CHARS)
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
  'note_read',
  'wiki_list',
  'wiki_read',
  'skill_list',
  'skill_read',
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

const ARTIFACT_REQUEST_RE = /\b(pdf|html|htm|png|jpe?g|webp|xlsx|xls|csv|pptx?)\b|产物|导出|生成文件|生成.*文件|生成.*报告|生成.*攻略/i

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

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value))
}

function isArtifactRef(value: unknown): value is ArtifactRef {
  if (!isRecord(value)) return false
  return typeof value.id === 'string'
    && typeof value.title === 'string'
    && typeof value.path === 'string'
    && typeof value.kind === 'string'
    && typeof value.mimeType === 'string'
    && typeof value.fileSize === 'number'
    && typeof value.updatedAt === 'number'
}

function extractArtifactsFromToolResult(result: unknown): ArtifactRef[] {
  const root = isRecord(result) ? result : null
  const details = isRecord(root?.details) ? root.details : null
  const direct = Array.isArray(root?.artifacts) ? root.artifacts : null
  const nested = Array.isArray(details?.artifacts) ? details.artifacts : null
  return [...(direct ?? []), ...(nested ?? [])]
    .filter(isArtifactRef)
    .filter((artifact, index, all) => all.findIndex((item) => item.path === artifact.path) === index)
}

function toolStatusDetail(status: ChatMessageToolPart['status']): string | undefined {
  if (status === 'running') return '运行中'
  if (status === 'error') return '失败'
  return undefined
}

function buildToolCallDisplay(part: ChatMessageToolPart): ToolCallDisplay {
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
  const slug = pickString(input, ['slug'])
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
    }
    return next
  }
  next.push(nextPart)
  return next
}

function appendArtifactParts(parts: ChatMessagePart[], artifacts: ArtifactRef[]): ChatMessagePart[] {
  if (artifacts.length === 0) return parts
  const existingPaths = new Set(
    parts
      .filter((part): part is Extract<ChatMessagePart, { type: 'artifact' }> => part.type === 'artifact')
      .map((part) => part.artifact.path),
  )
  const next = [...parts]
  for (const artifact of artifacts) {
    if (existingPaths.has(artifact.path)) continue
    existingPaths.add(artifact.path)
    next.push({ type: 'artifact', artifact })
  }
  return next
}

function allowedWriteToolsForRequest(message: string, selectedSkillCount: number): string[] {
  const isArtifactRequest = selectedSkillCount > 0 && ARTIFACT_REQUEST_RE.test(message)
  return [
    ...(isArtifactRequest ? [] : ['note_write']),
    'skill_create',
    'skill_update',
    'skill_toggle',
    'skill_import_zip',
    'skill_install_from_url',
    'shell',
    'resource_download',
  ]
}

function readAgentToolPayload(payload: AgentToolEventPayload): {
  toolCallId: string
  toolName: string
  state?: AgentToolEventPayload['state']
  input?: string
  inputDelta?: string
  output?: string
  artifacts?: ArtifactRef[]
  errorMessage?: string
  approval?: ChatToolApproval
} | null {
  const toolCallId = payload.toolCallId
  const toolName = payload.toolName
  if (!toolCallId || !toolName) return null
  const input = payload.inputPreview
  const inputDelta = 'delta' in payload ? payload.delta : undefined
  const output = 'outputPreview' in payload ? payload.outputPreview : undefined
  const artifacts = 'result' in payload ? extractArtifactsFromToolResult(payload.result) : undefined
  const errorMessage = 'error' in payload ? payload.error.message : undefined
  return { toolCallId, toolName, input, inputDelta, output, artifacts, errorMessage, state: payload.state }
}

function toChatToolApproval(request: DoiyApprovalRequest): ChatToolApproval {
  return {
    approvalId: request.id,
    kind: request.kind,
    details: request.details,
    reason: request.reason,
    riskLevel: request.riskLevel,
    status: 'pending',
    toolCallId: request.toolCall?.id ?? request.id,
    toolName: request.toolCall?.name ?? 'approval_required',
  }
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
  private readonly debugLogService = new ChatDebugLogService()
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
    this.debugLogService.appendEvent(active.debugLogPath, event)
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
    toolPart: ChatMessageToolPart & {
      state?: ChatStreamEventPayloadMap['chat.stream.tool']['state']
      inputDelta?: string
    },
  ): void {
    const message = this.messageService.getMessage(active.messageId)
    if (!message) return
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
    }
    mergedToolPart.display = buildToolCallDisplay(mergedToolPart)

    const nextParts = upsertToolPart(message.parts, mergedToolPart)
    this.messageService.updateMessageParts(active.messageId, nextParts, 'streaming')
    this.emit(active, 'chat.stream.tool', 'update', {
      toolCallId: mergedToolPart.toolCallId,
      toolName: mergedToolPart.toolName,
      status: mergedToolPart.status,
      state: toolPart.state ?? (mergedToolPart.status === 'done' ? 'result' : mergedToolPart.status === 'error' ? 'error' : undefined),
      inputDelta: toolPart.inputDelta,
      input: mergedToolPart.input,
      output: mergedToolPart.output,
      display: mergedToolPart.display,
      approval: mergedToolPart.approval,
    })
  }

  private appendArtifacts(active: ActiveChatStream, artifacts: ArtifactRef[] | undefined): void {
    if (!artifacts?.length) return
    const message = this.messageService.getMessage(active.messageId)
    if (!message) return
    const nextParts = appendArtifactParts(message.parts, artifacts)
    if (nextParts === message.parts) return
    this.messageService.updateMessageParts(active.messageId, nextParts, 'streaming')
    this.debugLogService.append(active.debugLogPath, {
      type: 'message.artifacts.appended',
      timestamp: Date.now(),
      streamId: active.streamId,
      sessionId: active.sessionId,
      messageId: active.messageId,
      data: {
        artifacts,
        partCountBefore: message.parts.length,
        partCountAfter: nextParts.length,
        parts: nextParts,
      },
    })
  }

  private emitApproval(active: ActiveChatStream, approval: ChatToolApproval, inputPreview?: string): void {
    this.emit(active, 'chat.stream.approval', 'update', {
      approval,
      inputPreview,
    })
  }

  private pauseForToolApproval(
    active: ActiveChatStream,
    request: DoiyApprovalRequest,
    state: DoiyAgentState,
    resume: PendingChatApproval['resume'],
  ): { paused: true } {
    if (!request.toolCall) {
      throw new Error('AGENT_APPROVAL_INVALID: Approval request is missing a tool call.')
    }
    if (active.pendingApproval) {
      throw new Error('AGENT_APPROVAL_CONFLICT: Another tool approval is already pending.')
    }

    const approval = toChatToolApproval(request)
    const inputPreview = stringifyPreview(request.toolCall.arguments)
    this.applyToolPart(active, {
      type: 'tool',
      approval,
      input: inputPreview,
      status: 'running',
      toolCallId: request.toolCall.id,
      toolName: request.toolCall.name,
    })
    this.emitApproval(active, approval, inputPreview)
    active.paused = true
    active.pendingApproval = {
      approval,
      request,
      resume,
      state,
    }
    return { paused: true }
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

    const approval: ChatToolApproval = {
      ...pending.approval,
      status: input.approved ? 'approved' : 'rejected',
    }
    this.applyToolPart(active, {
      type: 'tool',
      approval,
      output: input.approved ? undefined : (input.reason?.trim() || '已拒绝执行工具。'),
      status: input.approved ? 'running' : 'done',
      toolCallId: pending.approval.toolCallId,
      toolName: pending.approval.toolName,
    })
    this.emitApproval(active, approval)
    active.pendingApproval = undefined
    active.paused = false
    void this.runModelStream(
      active,
      pending.resume.sessionId,
      pending.resume.contextMessages,
      pending.resume.requestedModel,
      pending.resume.mode,
      pending.resume.wikiWriteback,
      {
        systemPromptAppend: pending.resume.systemPromptAppend,
        thinkingEnabled: pending.resume.thinkingEnabled,
        approvalResume: {
          decision: {
            approved: input.approved,
            reason: input.reason,
          },
          state: pending.state,
        },
      },
    )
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
    debugLogPath?: string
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
      parts: createUserMessageParts(input, message),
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
    active.debugLogPath = this.debugLogService.createStreamLog({
      streamId,
      sessionId: session.id,
      messageId: assistantMessage.id,
      userMessageId: userMessage.id,
      model: requestedModel,
      mode: input.mode ?? 'default',
      selectedSkillSlugs: input.selectedSkills?.map((skill) => skill.slug) ?? [],
    })

    this.activeStreams.set(streamId, active)
    this.logger.info({
      streamId,
      sessionId: session.id,
      model: requestedModel,
      mode: input.mode ?? 'default',
      wikiWriteback: input.wikiWriteback !== false,
      skillCount: input.selectedSkills?.length ?? 0,
      thinkingEnabled: input.thinkingEnabled === true,
      messageLength: message.length,
      clientViewId: input.clientViewId,
      debugLogPath: active.debugLogPath,
    }, 'stream started')

    this.emit(active, 'chat.stream.started', 'start', {
      session,
      userMessage,
      assistantMessage,
    })

    const mode: ChatPipelineMode = input.mode ?? 'default'
    const wikiWriteback = input.wikiWriteback !== false
    const systemPromptAppend = buildSkillContextPrompt(input.selectedSkills)
    const initialActivatedSkills = selectedSkillsToActivated(input.selectedSkills)
    void this.runModelStream(active, session.id, contextMessages, requestedModel, mode, wikiWriteback, {
      initialActivatedSkills,
      systemPromptAppend,
      thinkingEnabled: input.thinkingEnabled === true,
    })

    return {
      streamId,
      session,
      userMessage,
      assistantMessage,
      debugLogPath: active.debugLogPath,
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
    options?: {
      initialActivatedSkills?: DoiyActivatedSkillContext[]
      systemPromptAppend?: string
      thinkingEnabled?: boolean
      approvalResume?: {
        state: DoiyAgentState
        decision: { approved: boolean; reason?: string }
      }
    },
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
        skillPromptLength: options?.systemPromptAppend?.length ?? 0,
        thinkingEnabled: options?.thinkingEnabled === true,
        messageCount: contextMessages.length,
        messages: toLoggableModelMessages(contextMessages),
      }, 'model request')
      const runId = `chat:${active.streamId}`

      const pipeline = resolvePipeline(mode)
      this.debugLogService.append(active.debugLogPath, {
        type: 'model.request',
        timestamp: Date.now(),
        streamId: active.streamId,
        sessionId,
        messageId: active.messageId,
        data: {
          model: modelId,
          mode,
          wikiWriteback,
          thinkingEnabled: options?.thinkingEnabled === true,
          skillPromptLength: options?.systemPromptAppend?.length ?? 0,
          contextMessages: toLoggableModelMessages(contextMessages),
          initialActivatedSkills: options?.initialActivatedSkills,
        },
      })
      const result = await pipeline.execute({
        question,
        contextMessages,
        modelId,
        runId,
        thinkingEnabled: options?.thinkingEnabled === true,
        wikiWriteback,
        systemPromptAppend: options?.systemPromptAppend,
        initialActivatedSkills: options?.initialActivatedSkills,
        allowedWriteTools: allowedWriteToolsForRequest(question, options?.initialActivatedSkills?.length ?? 0),
        abortSignal: active.controller.signal,
        onEvent: (event) => {
          if (active.cancelled) return
          this.debugLogService.append(active.debugLogPath, {
            type: 'agent.event.raw',
            timestamp: Date.now(),
            streamId: active.streamId,
            sessionId,
            messageId: active.messageId,
            data: event,
          })
          if (event.kind === 'agent.query.delta') {
            const delta = String(event.payload.delta ?? '')
            if (!delta) return
            const partType = event.payload.partType === 'thinking' ? 'thinking' : 'text'
            const beforeMessage = this.messageService.getMessage(active.messageId)
            if (beforeMessage && shouldSuppressBoundaryTextDelta(beforeMessage.parts, delta, partType)) {
              this.debugLogService.append(active.debugLogPath, {
                type: 'message.delta.suppressed',
                timestamp: Date.now(),
                streamId: active.streamId,
                sessionId,
                messageId: active.messageId,
                data: {
                  partType,
                  delta,
                  reason: 'transient-boundary-text',
                  previousPartType: lastNonEmptyMessagePart(beforeMessage.parts)?.type,
                },
              })
              return
            }
            this.messageService.appendTextDelta(active.messageId, delta, partType)
            const currentMessage = this.messageService.getMessage(active.messageId)
            this.debugLogService.append(active.debugLogPath, {
              type: 'message.delta.appended',
              timestamp: Date.now(),
              streamId: active.streamId,
              sessionId,
              messageId: active.messageId,
              data: {
                partType,
                delta,
                partCount: currentMessage?.parts.length ?? 0,
              },
            })
            this.emit(active, 'chat.stream.delta', 'update', {
              partType,
              delta,
              fullText: event.payload.fullText,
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
              this.applyToolPart(active, {
                type: 'tool',
                toolCallId: parsed.toolCallId,
                toolName: parsed.toolName,
                status: 'running',
                state: parsed.state,
                input: parsed.input,
                inputDelta: parsed.inputDelta,
                approval: parsed.approval,
              })
              return
            }
            if (event.kind === 'agent.query.tool.complete') {
              this.applyToolPart(active, {
                type: 'tool',
                toolCallId: parsed.toolCallId,
                toolName: parsed.toolName,
                status: 'done',
                state: parsed.state,
                input: parsed.input,
                inputDelta: parsed.inputDelta,
                output: parsed.output,
                approval: parsed.approval,
              })
              this.appendArtifacts(active, parsed.artifacts)
              return
            }
            if (event.kind === 'agent.query.tool.error') {
              this.applyToolPart(active, {
                type: 'tool',
                toolCallId: parsed.toolCallId,
                toolName: parsed.toolName,
                status: 'error',
                state: parsed.state,
                input: parsed.input,
                inputDelta: parsed.inputDelta,
                output: parsed.errorMessage ?? 'Tool failed',
                approval: parsed.approval,
              })
            }
          }
        },
        onApprovalRequired: async (request, state) => this.pauseForToolApproval(active, request, state, {
          contextMessages,
          mode,
          requestedModel,
          sessionId,
          systemPromptAppend: options?.systemPromptAppend,
          thinkingEnabled: options?.thinkingEnabled,
          wikiWriteback,
        }),
        approvalResume: options?.approvalResume,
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

      const messageBeforeDone = this.messageService.getMessage(active.messageId)
      const incompleteTools = (messageBeforeDone?.parts ?? []).filter(isIncompleteToolPart)
      if (messageBeforeDone && incompleteTools.length > 0) {
        const toolNames = incompleteTools.map((tool) => tool.toolName).join(', ')
        const errorText = `模型在工具调用完成前停止，未完成的工具：${toolNames}。请重试，或换用工具调用更稳定的模型。`
        const failedParts = failIncompleteToolParts(messageBeforeDone.parts, errorText, buildToolCallDisplay)
        this.messageService.updateMessageParts(active.messageId, failedParts, 'streaming')
        const errorMessage = this.messageService.markError(active.messageId, 'INCOMPLETE_TOOL_CALL', errorText)
        this.debugLogService.append(active.debugLogPath, {
          type: 'stream.incomplete_tools_guard',
          timestamp: Date.now(),
          streamId: active.streamId,
          sessionId,
          messageId: active.messageId,
          data: {
            incompleteTools: incompleteTools.map((tool) => ({
              toolCallId: tool.toolCallId,
              toolName: tool.toolName,
              status: tool.status,
            })),
            errorText,
          },
        })
        if (errorMessage) {
          this.sessionService.touchSession(sessionId)
          this.emit(active, 'chat.stream.error', 'complete', {
            message: errorMessage,
            error: {
              code: 'INCOMPLETE_TOOL_CALL',
              message: errorText,
            },
          })
        }
        return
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
      if (error instanceof AgentApprovalPausedError) {
        this.logger.info({
          streamId: active.streamId,
          sessionId,
          approvalId: error.approval.id,
        }, 'stream paused for tool approval')
        active.paused = true
        return
      }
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
        const currentMessage = this.messageService.getMessage(active.messageId)
        const disposition = classifyChatStreamError({
          error,
          parts: currentMessage?.parts ?? [],
        })
        if (disposition.kind === 'complete') {
          this.logger.warn({
            streamId: active.streamId,
            sessionId,
            errorCode: disposition.code,
            errorMessage: disposition.message,
          }, 'stream recovered from non-fatal error')
          if (currentMessage && !hasTextPart(currentMessage.parts) && disposition.message.trim()) {
            this.messageService.appendTextDelta(active.messageId, disposition.message, 'text')
            this.emit(active, 'chat.stream.delta', 'update', {
              partType: 'text',
              delta: disposition.message,
              fullText: disposition.message,
            })
          }
          const completedMessage = this.messageService.markDone(active.messageId)
          if (completedMessage) {
            this.emit(active, 'chat.stream.completed', 'complete', {
              message: completedMessage,
              finishReason: 'error',
            })
          }
          return
        }
        this.logger.error({
          streamId: active.streamId,
          sessionId,
          errorCode: disposition.code,
          errorMessage: disposition.message,
        }, 'stream failed')
        const errorMessage = this.messageService.markError(active.messageId, disposition.code, disposition.message)

        if (errorMessage) {
          this.emit(active, 'chat.stream.error', 'complete', {
            message: errorMessage,
            error: {
              code: disposition.code,
              message: disposition.message,
            },
          })
        }
      }
    } finally {
      if (!active.paused) {
        this.activeStreams.delete(active.streamId)
      }
    }
  }
}
