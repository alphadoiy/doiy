export const AI_EDIT_TOOL_LABELS: Record<string, string> = {
  doc_read: '读取文档',
  doc_outline: '梳理结构',
  doc_inspect: '检查片段',
  doc_plan: '规划改动',
  doc_plan_update: '更新进度',
  clarify: '等待确认',
  doc_locate: '定位内容',
  doc_patch: '写入改动',
  doc_edit: '替换文本',
  doc_insert: '插入内容',
  doc_append: '追加内容',
  doc_rewrite: '重写文档',
  doc_diff: '整理差异',
  doc_verify: '验证结果',
}

export const AI_EDIT_TOOL_STATUS_BLACKLIST: Record<string, string> = {
  // doc_read only reads in-memory markdown and usually finishes in a few ms.
  // Showing it creates a blink with low user value.
  doc_read: '瞬时预读步骤，展示价值低且易造成闪烁感',
}

export function getAiEditToolLabel(toolName: string | null | undefined): string | null {
  if (!toolName) return null
  return AI_EDIT_TOOL_LABELS[toolName] ?? '处理文档'
}

export function shouldShowAiEditToolStatus(toolName: string | null | undefined): boolean {
  if (!toolName) return false
  return !(toolName in AI_EDIT_TOOL_STATUS_BLACKLIST)
}

export const AI_EDIT_INTENT_LABELS: Record<string, string> = {
  polish: '润色',
  summarize: '总结',
  continue: '续写',
  expand: '扩写',
  shorten: '精简',
  translate: '翻译',
  restructure: '整理结构',
  custom: '编辑',
}

export const AI_EDIT_SCOPE_LABELS: Record<string, string> = {
  selection: '选区',
  paragraph: '段落',
  section: '章节',
  document: '全文',
  append: '追加',
}

export function getAiEditIntentLabel(intent: string | null | undefined, fallback = '编辑'): string {
  if (!intent) return fallback
  return AI_EDIT_INTENT_LABELS[intent] ?? fallback
}

export function getAiEditScopeLabel(scope: string | null | undefined, fallback = '内容'): string {
  if (!scope) return fallback
  return AI_EDIT_SCOPE_LABELS[scope] ?? fallback
}
