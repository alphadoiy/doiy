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

export function getAiEditToolLabel(toolName: string | null | undefined): string | null {
  if (!toolName) return null
  return AI_EDIT_TOOL_LABELS[toolName] ?? '处理文档'
}
