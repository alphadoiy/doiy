import type { App } from 'electron'
import { randomUUID } from 'node:crypto'
import path from 'node:path'
import type { AssistantMessage as PiAssistantMessage, Message, UserMessage as PiUserMessage } from '@earendil-works/pi-ai'
import { type AfterToolCallResult, type AgentEvent, type AgentMessage, AgentHarness, InMemorySessionRepo } from '@earendil-works/pi-agent-core'
import { NodeExecutionEnv } from '@earendil-works/pi-agent-core/node'
import type {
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
  PiAgentMessageSnapshot,
  PiAgentStreamEvent,
  PiToolApprovalRequest,
  StartChatStreamInput,
  ToolCallDisplay,
} from '@/shared/ipc'
import { stringifyPreview, truncateText } from '@/shared/textPreview'
import { resolveModelConfig } from '../agent/PiModelResolver'
import { startAgentJob } from '../agent/AgentJobStarter'
import { isAgentEvent } from '../agent/agentHarnessEvents'
import { evaluateToolApproval, getToolApprovalCacheKey } from '../agent/toolApprovalPolicy'
import { buildAgentTools, buildWikiTools, createDefaultToolRegistry } from '../agent/tools'
import { loadChatModelSettings } from '../preferences/PreferenceService'
import { loadAgentWorkspaceSettings } from '../preferences/PreferenceService'
import { getHybridSearchService } from '../retrieval'
import { ChatMessageService } from './ChatMessageService'
import { ChatSessionService, DEFAULT_CHAT_SESSION_TITLE } from './ChatSessionService'
import { getLogger } from '../logging/LoggerService'
import type { ChatModelMessage } from './pipelines'
import type { DoiyActivatedSkillContext } from '../agent/types'
import { getNote } from '../notes/NoteService'
import { buildAvailableSkillsPrompt, buildSkillContextPrompt, expandSkillCommand } from '../skills'
import { appendWikiLog, listWikiPages, readWikiPage } from '../wiki'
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
const MAX_WIKI_INDEX_CHARS = 3000

type ActiveChatStream = {
  streamId: string
  sessionId: string
  messageId: string
  userMessageId: string
  runId: string
  mode: ChatPipelineMode
  model: string
  controller: AbortController
  seq: number
  cancelled: boolean
  paused?: boolean
  clientViewId?: string
  approvedToolApprovalKeys: Set<string>
  pendingApproval?: PendingChatApproval
  debugLogPath?: string
}

type PendingChatApproval = {
  approval: ChatToolApproval
  resolve: (decision: { approved: boolean; reason?: string }) => void
}

type ChatHarnessSession = {
  configKey: string
  harness: AgentHarness
  toolNames: string[]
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

function createPipelinePart(mode: ChatPipelineMode, wikiWriteback: boolean): ChatMessagePart {
  return { type: 'pipeline', mode, wikiWriteback }
}

function createUserMessageParts(input: StartChatStreamInput, message: string, mode: ChatPipelineMode, wikiWriteback: boolean): ChatMessagePart[] {
  const parts: ChatMessagePart[] = [createPipelinePart(mode, wikiWriteback), { type: 'text', text: message }]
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

function summarizePartsForLog(parts: ChatMessagePart[]): Array<Record<string, unknown>> {
  return parts.map((part) => {
    if (part.type === 'text' || part.type === 'thinking') {
      return {
        type: part.type,
        length: part.text.length,
        preview: truncateText(part.text, 300),
      }
    }
    if (part.type === 'tool') {
      return {
        type: part.type,
        toolCallId: part.toolCallId,
        toolName: part.toolName,
        status: part.status,
        hasInput: Boolean(part.input),
        hasOutput: Boolean(part.output),
        approvalStatus: part.approval?.status,
      }
    }
    if (part.type === 'pipeline') {
      return {
        type: part.type,
        mode: part.mode,
        wikiWriteback: part.wikiWriteback,
      }
    }
    if (part.type === 'citation') {
      return {
        type: part.type,
        documentId: part.documentId,
        documentName: part.documentName,
        page: part.page,
        paragraph: part.paragraph,
      }
    }
    if (part.type === 'artifact') {
      return {
        type: part.type,
        artifactId: part.artifact.id,
        title: part.artifact.title,
        path: part.artifact.path,
      }
    }
    if (part.type === 'input_document') {
      return {
        type: part.type,
        nodeCount: part.document.nodes.length,
      }
    }
    return { type: part.type }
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

function toPiSeedMessages(messages: ChatModelMessage[], model: ReturnType<typeof resolveModelConfig>['model']): Message[] {
  const seeded: Message[] = []
  let syntheticTimestamp = Date.now()
  for (const message of messages) {
    if (!message.content.trim()) continue
    if (message.role === 'system') continue
    if (message.role === 'user') {
      seeded.push({ role: 'user', content: message.content, timestamp: syntheticTimestamp++ } satisfies PiUserMessage)
      continue
    }
    seeded.push({
      role: 'assistant',
      content: [{ type: 'text', text: message.content }],
      api: model.api,
      provider: model.provider,
      model: model.id,
      usage: {
        input: 0,
        output: 0,
        cacheRead: 0,
        cacheWrite: 0,
        totalTokens: 0,
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
      },
      stopReason: 'stop',
      timestamp: syntheticTimestamp++,
    } satisfies PiAssistantMessage)
  }
  return seeded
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

function flattenWorkspaceRoots(baseCwd: string, additionalWorkingDirectories: string[]): string[] {
  return [baseCwd, ...additionalWorkingDirectories]
    .map((item) => path.resolve(item))
    .filter((item, index, arr) => arr.indexOf(item) === index)
}

function loadWikiIndexContext(): string | null {
  try {
    const indexPage = readWikiPage('index')
    if (indexPage?.content.trim()) {
      return indexPage.content.length > MAX_WIKI_INDEX_CHARS
        ? `${indexPage.content.slice(0, MAX_WIKI_INDEX_CHARS)}…`
        : indexPage.content
    }

    const pages = listWikiPages().filter((page) => page.slug !== 'index')
    if (pages.length === 0) return null

    return pages.map((page) => `- [[${page.slug}]] — ${page.title}`).join('\n')
  } catch {
    return null
  }
}

function toChatToolApproval(request: PiToolApprovalRequest): ChatToolApproval {
  return {
    approvalId: request.approvalId,
    kind: request.kind,
    details: request.details,
    reason: request.reason,
    riskLevel: request.riskLevel,
    status: 'pending',
    toolCallId: request.toolCallId,
    toolName: request.toolName,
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

function formatPiValue(value: unknown): string | undefined {
  if (value === undefined || value === null) return undefined
  if (typeof value === 'string') return value
  try {
    return JSON.stringify(value)
  } catch {
    return String(value)
  }
}

function shellResultFailure(details: unknown): string | null {
  const record = isRecord(details) ? details : null
  if (!record) return null
  if (record.failed === true || record.ok === false) {
    return typeof record.errorSummary === 'string' && record.errorSummary.trim()
      ? record.errorSummary.trim()
      : 'shell command failed'
  }
  const status = typeof record.status === 'string' ? record.status : ''
  const exitCode = typeof record.exitCode === 'number' ? record.exitCode : null
  if (status === 'failed' || status === 'terminated' || (exitCode !== null && exitCode !== 0)) {
    const stderr = typeof record.stderr === 'string' ? record.stderr.trim() : ''
    return [
      status === 'failed' ? 'process failed to start or crashed' : null,
      status === 'terminated' ? 'process terminated' : null,
      exitCode !== null && exitCode !== 0 ? `exit code ${exitCode}` : null,
      stderr ? stderr.split(/\r?\n/).slice(-4).join('\n') : null,
    ].filter(Boolean).join('\n')
  }
  return null
}

function shellFailureAfterToolCall(toolName: string, result: unknown): AfterToolCallResult | undefined {
  if (toolName !== 'shell') return undefined
  const toolResult = isRecord(result) ? result : null
  const details = toolResult?.details
  const errorSummary = shellResultFailure(details)
  if (!errorSummary) return undefined
  const patchedDetails = isRecord(details)
    ? { ...details, ok: false, failed: true, errorSummary }
    : { ok: false, failed: true, errorSummary }
  return {
    details: patchedDetails,
    isError: true,
    content: [{ type: 'text', text: JSON.stringify(patchedDetails) }],
  }
}

function readPiToolOutput(result: unknown): string | undefined {
  const record = isRecord(result) ? result : null
  const content = Array.isArray(record?.content) ? record.content : []
  const text = content
    .map((item) => {
      const part = isRecord(item) ? item : null
      return part?.type === 'text' && typeof part.text === 'string' ? part.text : ''
    })
    .filter(Boolean)
    .join('\n')
  return text || formatPiValue(result)
}

function readPiAssistantText(message: PiAgentMessageSnapshot): string {
  const record = isRecord(message) ? message : null
  const content = Array.isArray(record?.content) ? record.content : []
  return content
    .map((item) => {
      const part = isRecord(item) ? item : null
      return part?.type === 'text' && typeof part.text === 'string' ? part.text : ''
    })
    .join('')
}

function readPiAssistantError(message: PiAgentMessageSnapshot): string | null {
  const record = isRecord(message) ? message : null
  if (record?.role !== 'assistant') return null
  if (typeof record.errorMessage === 'string' && record.errorMessage.trim()) {
    return record.errorMessage.trim()
  }
  if (record.stopReason === 'error') {
    return 'Model request failed without an error message.'
  }
  return null
}

function toPiMessageSnapshot(message: AgentMessage): PiAgentMessageSnapshot {
  return message as unknown as PiAgentMessageSnapshot
}

function toPiMessageSnapshots(messages: AgentMessage[]): PiAgentMessageSnapshot[] {
  return messages.map(toPiMessageSnapshot)
}

function toPiAgentStreamEvent(event: AgentEvent): PiAgentStreamEvent {
  switch (event.type) {
    case 'agent_start':
      return { type: 'agent_start' }
    case 'agent_end':
      return { type: 'agent_end', messages: toPiMessageSnapshots(event.messages) }
    case 'turn_start':
      return { type: 'turn_start' }
    case 'turn_end':
      return { type: 'turn_end', message: toPiMessageSnapshot(event.message), toolResults: toPiMessageSnapshots(event.toolResults) }
    case 'message_start':
      return { type: 'message_start', message: toPiMessageSnapshot(event.message) }
    case 'message_update':
      return {
        type: 'message_update',
        assistantMessageEvent: event.assistantMessageEvent as unknown as { type: string; [key: string]: unknown },
        message: toPiMessageSnapshot(event.message),
      }
    case 'message_end':
      return { type: 'message_end', message: toPiMessageSnapshot(event.message) }
    case 'tool_execution_start':
      return { type: 'tool_execution_start', args: event.args, toolCallId: event.toolCallId, toolName: event.toolName }
    case 'tool_execution_update':
      return {
        type: 'tool_execution_update',
        args: event.args,
        partialResult: event.partialResult,
        toolCallId: event.toolCallId,
        toolName: event.toolName,
      }
    case 'tool_execution_end':
      return {
        type: 'tool_execution_end',
        isError: event.isError,
        result: event.result,
        toolCallId: event.toolCallId,
        toolName: event.toolName,
      }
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

  private emitPiEvent(active: ActiveChatStream, event: PiAgentStreamEvent): void {
    this.emit(active, 'chat.pi.event', 'update', { event })
  }

  private emitSyntheticTextUpdate(active: ActiveChatStream, text: string, partType: 'text' | 'thinking' = 'text'): void {
    const event: PiAgentStreamEvent = {
      type: 'message_update',
      message: {
        role: 'assistant',
        content: [{ type: partType, text }],
        timestamp: Date.now(),
      },
      assistantMessageEvent: {
        type: partType === 'thinking' ? 'thinking_delta' : 'text_delta',
        delta: text,
      },
    }
    this.emitPiEvent(active, event)
  }

  private handlePiEvent(active: ActiveChatStream, event: PiAgentStreamEvent): void {
    if (event.type === 'message_update') {
      const streamEvent = isRecord(event.assistantMessageEvent) ? event.assistantMessageEvent : null
      if (!streamEvent) return
      const type = streamEvent.type
      if (type === 'text_delta' || type === 'thinking_delta') {
        const delta = typeof streamEvent.delta === 'string' ? streamEvent.delta : ''
        if (!delta) return
        const partType = type === 'thinking_delta' ? 'thinking' : 'text'
        const beforeMessage = this.messageService.getMessage(active.messageId)
        if (beforeMessage && shouldSuppressBoundaryTextDelta(beforeMessage.parts, delta, partType)) {
          this.debugLogService.append(active.debugLogPath, {
            type: 'message.delta.suppressed',
            timestamp: Date.now(),
            streamId: active.streamId,
            sessionId: active.sessionId,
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
          sessionId: active.sessionId,
          messageId: active.messageId,
          data: {
            partType,
            delta,
            partCount: currentMessage?.parts.length ?? 0,
          },
        })
      }
      return
    }

    if (event.type === 'message_end' && event.message.role === 'assistant') {
      const message = this.messageService.getMessage(active.messageId)
      const hasText = Boolean(message?.parts.some((part) => (part.type === 'text' || part.type === 'thinking') && part.text.trim()))
      const text = readPiAssistantText(event.message)
      if (!hasText && text.trim()) {
        this.messageService.appendTextDelta(active.messageId, text, 'text')
      }
      return
    }

    if (event.type === 'tool_execution_start') {
      this.applyToolPart(active, {
        type: 'tool',
        input: formatPiValue(event.args),
        status: 'running',
        toolCallId: event.toolCallId,
        toolName: event.toolName,
      })
      return
    }

    if (event.type === 'tool_execution_update') {
      this.applyToolPart(active, {
        type: 'tool',
        input: formatPiValue(event.args),
        output: readPiToolOutput(event.partialResult),
        status: 'running',
        toolCallId: event.toolCallId,
        toolName: event.toolName,
      })
      return
    }

    if (event.type === 'tool_execution_end') {
      this.applyToolPart(active, {
        type: 'tool',
        output: readPiToolOutput(event.result),
        status: event.isError ? 'error' : 'done',
        toolCallId: event.toolCallId,
        toolName: event.toolName,
      })
      if (!event.isError) {
        this.appendArtifacts(active, extractArtifactsFromToolResult(event.result))
      }
    }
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
    this.debugLogService.append(active.debugLogPath, {
      type: 'message.tool_part.upserted',
      timestamp: Date.now(),
      streamId: active.streamId,
      sessionId: active.sessionId,
      messageId: active.messageId,
      data: {
        runId: active.runId,
        toolCallId: mergedToolPart.toolCallId,
        toolName: mergedToolPart.toolName,
        status: mergedToolPart.status,
        hasInput: Boolean(mergedToolPart.input),
        hasOutput: Boolean(mergedToolPart.output),
        approvalStatus: mergedToolPart.approval?.status,
        partCountBefore: message.parts.length,
        partCountAfter: nextParts.length,
      },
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

  private pauseForToolApproval(
    active: ActiveChatStream,
    request: PiToolApprovalRequest,
  ): Promise<{ approved: boolean; reason?: string }> {
    if (active.pendingApproval) {
      throw new Error('AGENT_APPROVAL_CONFLICT: Another tool approval is already pending.')
    }

    return new Promise((resolve) => {
      const approval = toChatToolApproval(request)
      const inputPreview = stringifyPreview(request.args)
      this.applyToolPart(active, {
        type: 'tool',
        approval,
        input: inputPreview,
        status: 'running',
        toolCallId: request.toolCallId,
        toolName: request.toolName,
      })
      this.emitPiEvent(active, {
        type: 'tool_approval_required',
        approval,
        inputPreview,
      })
      this.debugLogService.append(active.debugLogPath, {
        type: 'tool.approval.requested',
        timestamp: Date.now(),
        streamId: active.streamId,
        sessionId: active.sessionId,
        messageId: active.messageId,
        data: {
          runId: active.runId,
          approvalId: request.approvalId,
          toolCallId: request.toolCallId,
          toolName: request.toolName,
          riskLevel: request.riskLevel,
          reason: request.reason,
        },
      })
      active.paused = true
      active.pendingApproval = {
        approval,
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
    active.pendingApproval = undefined
    active.paused = false
    this.debugLogService.append(active.debugLogPath, {
      type: 'tool.approval.decided',
      timestamp: Date.now(),
      streamId: active.streamId,
      sessionId: active.sessionId,
      messageId: active.messageId,
      data: {
        runId: active.runId,
        approvalId: input.approvalId,
        toolCallId: input.toolCallId,
        approved: input.approved,
        hasReason: Boolean(input.reason?.trim()),
      },
    })
    pending.resolve({
      approved: input.approved,
      reason: input.reason,
    })
    return true
  }

  private buildContextMessages(sessionId: string, excludeMessageIds = new Set<string>()): ChatModelMessage[] {
    const persistedMessages = this.messageService.listMessages(sessionId)
    const modelMessages = persistedMessages
      .filter((message) => !excludeMessageIds.has(message.id))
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

  private scheduleWikiWriteback(input: {
    answer: string
    question: string
    runId: string
    active?: ActiveChatStream
  }): void {
    this.debugLogService.append(input.active?.debugLogPath, {
      type: 'wiki.writeback.scheduling',
      timestamp: Date.now(),
      streamId: input.active?.streamId ?? input.runId,
      sessionId: input.active?.sessionId ?? '',
      messageId: input.active?.messageId,
      data: {
        runId: input.runId,
        answerLength: input.answer.length,
        questionLength: input.question.length,
      },
    })
    appendWikiLog({
      kind: 'query',
      title: input.question.slice(0, 80),
      runId: input.runId,
      trigger: 'chat',
      status: 'succeeded',
    })

    try {
      startAgentJob({
        taskType: 'wiki_persist_insight',
        payload: {
          question: input.question,
          answer: input.answer,
          trigger: 'post-query',
          sourceRunId: input.runId,
        },
      })
    } catch (error) {
      this.debugLogService.append(input.active?.debugLogPath, {
        type: 'wiki.writeback.schedule_failed',
        timestamp: Date.now(),
        streamId: input.active?.streamId ?? input.runId,
        sessionId: input.active?.sessionId ?? '',
        messageId: input.active?.messageId,
        data: {
          runId: input.runId,
          error: error instanceof Error ? error.message : String(error),
        },
      })
      this.logger.warn({
        runId: input.runId,
        error: error instanceof Error ? error.message : String(error),
      }, 'wiki writeback scheduling failed')
    }
  }

  private async buildPromptInput(input: {
    mode: ChatPipelineMode
    question: string
    contextDocumentIds?: string[]
  }): Promise<{ prompt: string; citations: AgentCitation[] }> {
    if (input.mode === 'default' || input.mode === 'wiki') {
      return { prompt: input.question, citations: [] }
    }

    const retrievalResult = await getHybridSearchService().search({
      question: input.question,
      mode: 'global',
      contextDocumentIds: input.contextDocumentIds,
      topK: 5,
    })
    const citations = retrievalResult.citations.map((citation) => ({
      chunkId: citation.chunkId,
      documentId: citation.documentId,
      documentName: citation.documentName,
      startOffset: citation.startOffset,
      endOffset: citation.endOffset,
      offsetScope: citation.offsetScope,
      page: citation.page,
      paragraph: citation.paragraph,
      quote: citation.quote,
    })) satisfies AgentCitation[]
    const knowledgeContext = retrievalResult.chunks
      .slice(0, 5)
      .map((chunk, index) => `[${index + 1}] ${chunk.documentName}${chunk.page ? ` 第${chunk.page}页` : chunk.paragraph ? ` 第${chunk.paragraph}段` : ''}\n${chunk.content}`)
      .join('\n\n')
    return {
      citations,
      prompt: `问题：${input.question}\n\n可用引用：\n${knowledgeContext}`,
    }
  }

  private async createChatHarness(input: {
    allowedWriteTools: string[]
    contextMessages: ChatModelMessage[]
    mode: ChatPipelineMode
    modelId: string
    sessionId: string
    systemPromptAppend?: string
    thinkingEnabled?: boolean
  }): Promise<ChatHarnessSession> {
    const { model, apiKey } = resolveModelConfig(this.app, input.modelId)
    const workspace = loadAgentWorkspaceSettings(this.app)
    const roots = flattenWorkspaceRoots(process.cwd(), workspace.additionalWorkingDirectories)
    const searchService = getHybridSearchService()
    const tools = input.mode === 'wiki'
      ? buildWikiTools({ allowWrite: false })
      : buildAgentTools(roots, {
          allowedWriteTools: input.allowedWriteTools,
          enableWriteTools: true,
          getSearchService: () => searchService,
        })
    const toolNames = tools.map((tool) => tool.name)
    const baseSystemPrompt = input.mode === 'wiki'
      ? (() => {
          const parts = [
            '你是 Doiy Wiki 助手。',
            '你只能基于现有 Wiki 页面回答，不要把回答建立在知识库检索上。',
            '回答应结构化、简洁、中文输出。',
            '可以使用 wiki_list、wiki_read 查看已有页面。',
          ]
          const wikiIndexContext = loadWikiIndexContext()
          if (wikiIndexContext) {
            parts.push('', '## 当前 Wiki 索引', wikiIndexContext)
          }
          return parts.join('\n')
        })()
      : [
          '你是 Doiy Agent。若知识库引用存在，必须优先基于引用内容回答。',
          input.mode === 'knowledge'
            ? '当前处于知识库模式：必须优先使用本轮提供的引用上下文，也可以用 knowledge_search 追加检索。'
            : '回答中不要编造未命中的事实；依据不足时明确说明未找到足够依据。',
          `你有以下工具可用：${toolNames.join('、')}。根据任务需要合理使用工具。`,
          '你可以使用写入工具来创建笔记、文档或执行命令，但请谨慎操作，执行前确认用户意图。',
          'Skill 链路规则：Skill 是本地文件夹。若用户点名或任务明显匹配某个 Skill，必须先调用 skill_use 加载该 Skill；如果当前 prompt 已包含 <doiy_skills> 或 <skill> 块，则说明 Skill 已加载，直接依据其中的 SKILL.md 使用 read/glob/rg/shell 等普通工具继续。不要只口头提到 Skill，也不要绕过已加载的 Skill 指令直接执行 shell。',
          '生成 PDF、HTML、图片、表格或其他文件产物时，必须通过 shell 在工作区或 .doiy/runtime/artifacts/skills 下创建真实文件；不要用 note_write 或 knowledge_create 保存中间 HTML、临时文件或最终产物。note_write 只用于用户明确要求创建/更新笔记。',
          '运行 Skill 附带脚本时使用 shell，并优先按 SKILL.md、README、package manifest 或脚本 --help 中的说明执行。若脚本需要 Python 共享沙箱依赖，可在 shell 中使用 envProfile="python-sandbox"。命令报错时根据 stderr/stdout 调整路径、参数或依赖安装步骤继续推进。',
          'shell 命令可能 30 秒软超时并返回 processId；这表示进程仍在运行。先用 shell action="observe" 查看 stdout/stderr 和完成状态，再决定继续等待、终止或调整命令，避免重复启动同一长任务。若 shell 结果 ok=false、failed=true 或 exitCode 非 0，必须把该步骤视为失败。',
          '交付文件前必须用 shell/read 验证目标文件真实存在、大小合理，并确认工具返回 artifacts 中包含最终文件；如果 PDF 没生成，不要声称完成 PDF，只能说明已生成的替代产物和失败原因。',
          '回答尽量简洁，中文输出。',
          buildAvailableSkillsPrompt(),
        ].join('\n')
    const systemPrompt = input.systemPromptAppend?.trim()
      ? `${baseSystemPrompt}\n\n${input.systemPromptAppend.trim()}`
      : baseSystemPrompt
    const configKey = JSON.stringify({
      allowedWriteTools: input.allowedWriteTools,
      mode: input.mode,
      modelId: model.id,
      roots,
      systemPrompt,
      thinkingEnabled: input.thinkingEnabled === true,
      toolNames,
    })
    const repo = new InMemorySessionRepo()
    const harnessSession = await repo.create({ id: input.sessionId })
    for (const message of toPiSeedMessages(input.contextMessages, model)) {
      await harnessSession.appendMessage(message)
    }

    const harness = new AgentHarness({
      activeToolNames: toolNames,
      env: new NodeExecutionEnv({ cwd: process.cwd() }),
      getApiKeyAndHeaders: async () => (apiKey ? { apiKey } : undefined),
      model,
      session: harnessSession,
      systemPrompt,
      thinkingLevel: input.thinkingEnabled ? 'medium' : 'off',
      tools,
    })
    return { configKey, harness, toolNames }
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
    const mode: ChatPipelineMode = input.mode ?? 'default'
    const wikiWriteback = input.wikiWriteback !== false

    const userMessage = this.messageService.createMessage({
      sessionId: session.id,
      role: 'user',
      parts: createUserMessageParts(input, message, mode, wikiWriteback),
      status: 'done',
    })

    const contextMessages = this.buildContextMessages(session.id, new Set([userMessage.id]))

    const assistantMessage = this.messageService.createMessage({
      sessionId: session.id,
      role: 'assistant',
      parts: [createPipelinePart(mode, wikiWriteback), { type: 'text', text: '' }],
      status: 'streaming',
    })

    this.sessionService.touchSession(session.id, now)

    const streamId = randomUUID()
    const runId = `chat:${streamId}`
    const active: ActiveChatStream = {
      streamId,
      sessionId: session.id,
      messageId: assistantMessage.id,
      userMessageId: userMessage.id,
      runId,
      mode,
      model: requestedModel,
      controller: new AbortController(),
      seq: 0,
      cancelled: false,
      clientViewId: input.clientViewId,
      approvedToolApprovalKeys: new Set(),
    }
    active.debugLogPath = this.debugLogService.createStreamLog({
      streamId,
      sessionId: session.id,
      messageId: assistantMessage.id,
      userMessageId: userMessage.id,
      model: requestedModel,
      mode,
      wikiWriteback,
      thinkingEnabled: input.thinkingEnabled === true,
      clientViewId: input.clientViewId,
      selectedSkillSlugs: input.selectedSkills?.map((skill) => skill.slug) ?? [],
    })
    this.debugLogService.append(active.debugLogPath, {
      type: 'stream.input.persisted',
      timestamp: now,
      streamId,
      sessionId: session.id,
      messageId: assistantMessage.id,
      data: {
        runId,
        userMessageId: userMessage.id,
        assistantMessageId: assistantMessage.id,
        messageLength: message.length,
        inputDocumentNodeCount: input.inputDocument?.nodes.length ?? 0,
        contextMessageCount: contextMessages.length,
        userParts: summarizePartsForLog(userMessage.parts),
        assistantParts: summarizePartsForLog(assistantMessage.parts),
      },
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

    const systemPromptAppend = buildSkillContextPrompt(input.selectedSkills)
    const initialActivatedSkills = selectedSkillsToActivated(input.selectedSkills)
    let modelMessage = message
    try {
      modelMessage = expandSkillCommand(message)
    } catch (error) {
      this.logger.warn({
        error: error instanceof Error ? error.message : String(error),
        message: message.slice(0, 120),
      }, 'skill command expansion failed')
    }

    void this.runModelStream(active, session.id, contextMessages, modelMessage, requestedModel, mode, wikiWriteback, {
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

    this.debugLogService.append(active.debugLogPath, {
      type: 'stream.cancel.requested',
      timestamp: Date.now(),
      streamId: active.streamId,
      sessionId: active.sessionId,
      messageId: active.messageId,
      data: {
        runId: active.runId,
        seq: active.seq,
        paused: active.paused === true,
        hasPendingApproval: Boolean(active.pendingApproval),
      },
    })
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
      active.pendingApproval.resolve({
        approved: false,
        reason: '用户已取消本次请求。',
      })
      active.pendingApproval = undefined
    }
    active.controller.abort('user_cancelled')
    this.debugLogService.append(active.debugLogPath, {
      type: 'stream.cancel.completed',
      timestamp: Date.now(),
      streamId: active.streamId,
      sessionId: active.sessionId,
      messageId: active.messageId,
      data: {
        runId: active.runId,
      },
    })
    return true
  }

  private async runModelStream(
    active: ActiveChatStream,
    sessionId: string,
    contextMessages: ChatModelMessage[],
    question: string,
    requestedModel: string,
    mode: ChatPipelineMode,
    wikiWriteback: boolean,
    options?: {
      initialActivatedSkills?: DoiyActivatedSkillContext[]
      systemPromptAppend?: string
      thinkingEnabled?: boolean
    },
  ): Promise<void> {
    try {
      const modelId = requestedModel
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
      const promptInput = await this.buildPromptInput({
        contextDocumentIds: undefined,
        mode,
        question,
      })
      const allowedWriteTools = allowedWriteToolsForRequest(question, options?.initialActivatedSkills?.length ?? 0)
      const runId = active.runId
      this.debugLogService.append(active.debugLogPath, {
        type: 'prompt.built',
        timestamp: Date.now(),
        streamId: active.streamId,
        sessionId,
        messageId: active.messageId,
        data: {
          runId,
          mode,
          questionLength: question.length,
          promptLength: promptInput.prompt.length,
          citationCount: promptInput.citations.length,
          citationDocuments: [...new Set(promptInput.citations.map((citation) => citation.documentName || citation.documentId))].slice(0, 20),
          allowedWriteTools,
        },
      })
      const harnessSession = await this.createChatHarness({
        allowedWriteTools,
        contextMessages,
        modelId,
        mode,
        sessionId,
        systemPromptAppend: options?.systemPromptAppend,
        thinkingEnabled: options?.thinkingEnabled === true,
      })
      this.debugLogService.append(active.debugLogPath, {
        type: 'agent.session.resolved',
        timestamp: Date.now(),
        streamId: active.streamId,
        sessionId,
        messageId: active.messageId,
        data: {
          runId,
          harness: true,
          reused: false,
          mode,
          model: modelId,
          allowedWriteTools,
          configKey: harnessSession.configKey,
        },
      })
      const { harness } = harnessSession
      const registry = createDefaultToolRegistry()
      let terminalModelError: string | null = null
      const unsubscribeToolCall = harness.on('tool_call', async (event) => {
        const manifest = registry.get(event.toolName)
        this.debugLogService.append(active.debugLogPath, {
          type: 'tool.before_call',
          timestamp: Date.now(),
          streamId: active.streamId,
          sessionId,
          messageId: active.messageId,
          data: {
            runId,
            toolCallId: event.toolCallId,
            toolName: event.toolName,
            humanIntervention: manifest?.humanIntervention ?? 'unknown',
            riskLevel: manifest?.riskLevel,
            argsPreview: stringifyPreview(event.input, 2000),
          },
        })
        if (!manifest) return undefined
        const approvalDecision = evaluateToolApproval(manifest, event.input, active.approvedToolApprovalKeys)
        if (approvalDecision.action === 'allow') {
          if (manifest.humanIntervention !== 'never') {
            this.debugLogService.append(active.debugLogPath, {
              type: 'tool.approval.auto_allowed',
              timestamp: Date.now(),
              streamId: active.streamId,
              sessionId,
              messageId: active.messageId,
              data: {
                runId,
                toolCallId: event.toolCallId,
                toolName: event.toolName,
                reason: approvalDecision.reason,
              },
            })
          }
          return undefined
        }
        const decision = await this.pauseForToolApproval(active, {
          approvalId: `approval-${event.toolCallId}`,
          args: event.input,
          kind: 'tool-call',
          reason: manifest.humanIntervention === 'always'
            ? `Tool "${event.toolName}" is marked as always requiring approval.`
            : `Tool "${event.toolName}" requires user review before execution.`,
          riskLevel: manifest.riskLevel,
          toolCallId: event.toolCallId,
          toolName: event.toolName,
        })
        if (decision.approved) {
          const cacheKey = getToolApprovalCacheKey(manifest, event.input)
          if (cacheKey) active.approvedToolApprovalKeys.add(cacheKey)
          return undefined
        }
        this.debugLogService.append(active.debugLogPath, {
          type: 'tool.before_call.blocked',
          timestamp: Date.now(),
          streamId: active.streamId,
          sessionId,
          messageId: active.messageId,
          data: {
            runId,
            toolCallId: event.toolCallId,
            toolName: event.toolName,
            reason: decision.reason?.trim() || 'User rejected this tool call.',
          },
        })
        return {
          block: true,
          reason: decision.reason?.trim() || 'User rejected this tool call.',
        }
      })
      const unsubscribeToolResult = harness.on('tool_result', async (event) => {
        return shellFailureAfterToolCall(event.toolName, { content: event.content, details: event.details })
      })
      const unsubscribe = harness.subscribe((agentEvent) => {
        if (active.cancelled) return
        if (!isAgentEvent(agentEvent)) return
        const event = toPiAgentStreamEvent(agentEvent)
        this.debugLogService.append(active.debugLogPath, {
          type: 'agent.pi_event.raw',
          timestamp: Date.now(),
          streamId: active.streamId,
          sessionId,
          messageId: active.messageId,
          data: event,
        })
        this.handlePiEvent(active, event)
        if (event.type === 'message_start' || event.type === 'message_end' || event.type === 'turn_end') {
          terminalModelError = readPiAssistantError(event.message) ?? terminalModelError
        } else if (event.type === 'agent_end') {
          for (const message of event.messages) {
            terminalModelError = readPiAssistantError(message) ?? terminalModelError
          }
        }
        this.emitPiEvent(active, event)
      })
      const abortHandler = () => {
        void harness.abort()
      }
      active.controller.signal.addEventListener('abort', abortHandler, { once: true })
      try {
        this.debugLogService.append(active.debugLogPath, {
          type: 'agent.prompt.started',
          timestamp: Date.now(),
          streamId: active.streamId,
          sessionId,
          messageId: active.messageId,
          data: {
            runId,
            promptLength: promptInput.prompt.length,
          },
        })
        await harness.prompt(promptInput.prompt)
        await harness.waitForIdle()
        this.debugLogService.append(active.debugLogPath, {
          type: 'agent.prompt.idle',
          timestamp: Date.now(),
          streamId: active.streamId,
          sessionId,
          messageId: active.messageId,
          data: {
            runId,
          },
        })
      } finally {
        active.controller.signal.removeEventListener('abort', abortHandler)
        unsubscribe()
        unsubscribeToolCall()
        unsubscribeToolResult()
      }

      if (active.cancelled) {
        return
      }

      if (terminalModelError) {
        throw new Error(`MODEL_API_ERROR: ${terminalModelError}`)
      }

      this.emit(active, 'chat.stream.meta', 'update', {
        model: modelId,
      })

      const current = this.messageService.getMessage(active.messageId)
      const hasTextContent = Boolean(
        current?.parts.some((part) => (part.type === 'text' || part.type === 'thinking') && part.text.trim()),
      )
      const normalizedAnswer = (current?.parts ?? [])
        .filter((part): part is Extract<ChatMessagePart, { type: 'text' }> => part.type === 'text')
        .map((part) => part.text)
        .join('')
        .trim()
      const toolParts = (current?.parts ?? []).filter((part): part is ChatMessageToolPart => part.type === 'tool')
      this.debugLogService.append(active.debugLogPath, {
        type: 'message.snapshot.before_finalize',
        timestamp: Date.now(),
        streamId: active.streamId,
        sessionId,
        messageId: active.messageId,
        data: {
          runId: active.runId,
          hasTextContent,
          answerLength: normalizedAnswer.length,
          toolCount: toolParts.length,
          parts: summarizePartsForLog(current?.parts ?? []),
        },
      })
      const toolOnlySummary = (() => {
        if (normalizedAnswer || toolParts.length === 0) return ''
        const lastTool = toolParts[toolParts.length - 1]
        if (lastTool.status === 'error') {
          return `工具 ${lastTool.toolName} 调用失败：${lastTool.output ?? '请展开工具卡片查看详情。'}`
        }
        return `已完成工具 ${lastTool.toolName} 调用。`
      })()

      if (!hasTextContent && (normalizedAnswer || toolOnlySummary)) {
        const visibleText = normalizedAnswer || toolOnlySummary
        const preservedParts = (current?.parts ?? []).filter((part) =>
          part.type !== 'text' || part.text.trim(),
        )
        this.messageService.updateMessageParts(active.messageId, [...preservedParts, { type: 'text', text: visibleText }], 'streaming')
        this.emitSyntheticTextUpdate(active, visibleText)
      }

      if (promptInput.citations.length > 0) {
        const latestMessage = this.messageService.getMessage(active.messageId)
        if (latestMessage) {
          const nonCitationParts = latestMessage.parts.filter((part) => part.type !== 'citation')
          const citationParts = promptInput.citations.slice(0, 8).map(toCitationPart)
          this.messageService.updateMessageParts(active.messageId, [...nonCitationParts, ...citationParts], 'streaming')
          this.debugLogService.append(active.debugLogPath, {
            type: 'message.citations.appended',
            timestamp: Date.now(),
            streamId: active.streamId,
            sessionId,
            messageId: active.messageId,
            data: {
              runId: active.runId,
              citationCount: citationParts.length,
              totalCitationCount: promptInput.citations.length,
              documents: citationParts.map((part) => part.documentName || part.documentId),
            },
          })
        }
      }

      if (mode === 'wiki' && wikiWriteback && normalizedAnswer) {
        this.scheduleWikiWriteback({
          answer: normalizedAnswer,
          active,
          question,
          runId,
        })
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
          this.debugLogService.append(active.debugLogPath, {
            type: 'stream.failed',
            timestamp: Date.now(),
            streamId: active.streamId,
            sessionId,
            messageId: active.messageId,
            data: {
              runId: active.runId,
              code: 'INCOMPLETE_TOOL_CALL',
              message: errorText,
              finalStatus: errorMessage.status,
              parts: summarizePartsForLog(errorMessage.parts),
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
      this.debugLogService.append(active.debugLogPath, {
        type: 'stream.completed',
        timestamp: Date.now(),
        streamId: active.streamId,
        sessionId,
        messageId: active.messageId,
        data: {
          runId: active.runId,
          finishReason: 'stop',
          finalStatus: finalMessage.status,
          parts: summarizePartsForLog(finalMessage.parts),
        },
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
        this.debugLogService.append(active.debugLogPath, {
          type: 'stream.aborted',
          timestamp: Date.now(),
          streamId: active.streamId,
          sessionId,
          messageId: active.messageId,
          data: {
            runId: active.runId,
            reason: String(active.controller.signal.reason ?? 'aborted'),
          },
        })
      } else {
        const currentMessage = this.messageService.getMessage(active.messageId)
        const disposition = classifyChatStreamError({
          error,
          parts: currentMessage?.parts ?? [],
        })
        this.debugLogService.append(active.debugLogPath, {
          type: 'stream.error.classified',
          timestamp: Date.now(),
          streamId: active.streamId,
          sessionId,
          messageId: active.messageId,
          data: {
            runId: active.runId,
            disposition,
            rawError: error instanceof Error ? {
              name: error.name,
              message: error.message,
              stack: error.stack,
            } : String(error),
            parts: summarizePartsForLog(currentMessage?.parts ?? []),
          },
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
            this.emitSyntheticTextUpdate(active, disposition.message)
          }
          const completedMessage = this.messageService.markDone(active.messageId)
          if (completedMessage) {
            this.emit(active, 'chat.stream.completed', 'complete', {
              message: completedMessage,
              finishReason: 'error',
            })
            this.debugLogService.append(active.debugLogPath, {
              type: 'stream.completed',
              timestamp: Date.now(),
              streamId: active.streamId,
              sessionId,
              messageId: active.messageId,
              data: {
                runId: active.runId,
                finishReason: 'error',
                recovered: true,
                finalStatus: completedMessage.status,
                parts: summarizePartsForLog(completedMessage.parts),
              },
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
          this.debugLogService.append(active.debugLogPath, {
            type: 'stream.failed',
            timestamp: Date.now(),
            streamId: active.streamId,
            sessionId,
            messageId: active.messageId,
            data: {
              runId: active.runId,
              code: disposition.code,
              message: disposition.message,
              finalStatus: errorMessage.status,
              parts: summarizePartsForLog(errorMessage.parts),
            },
          })
        }
      }
    } finally {
      this.debugLogService.append(active.debugLogPath, {
        type: 'stream.cleanup',
        timestamp: Date.now(),
        streamId: active.streamId,
        sessionId,
        messageId: active.messageId,
        data: {
          runId: active.runId,
          paused: active.paused === true,
          activeBeforeCleanup: this.activeStreams.has(active.streamId),
        },
      })
      if (!active.paused) {
        this.activeStreams.delete(active.streamId)
      }
    }
  }
}
