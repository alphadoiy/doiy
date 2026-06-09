import { buildAvailableSkillsPrompt } from '../skills'
import type { DoiyToolManifest } from './tools'

export type DoiyPromptProfile = 'query' | 'wiki' | 'ai-edit' | 'chat'

export interface DoiyPromptBuilderInput {
  profile: DoiyPromptProfile
  manifests: DoiyToolManifest[]
  systemPromptOverride?: string
  systemPromptAppend?: string
}

function promptSnippet(manifest: DoiyToolManifest): string {
  return manifest.prompt?.snippet?.trim() || manifest.description.trim()
}

function buildToolPrompt(manifests: DoiyToolManifest[]): string {
  if (manifests.length === 0) return '本轮没有注册工具。'
  return manifests
    .map((manifest) => `- ${manifest.name}: ${promptSnippet(manifest)}`)
    .join('\n')
}

function buildPromptGuidelines(manifests: DoiyToolManifest[]): string {
  const guidelines = new Set<string>()
  for (const manifest of manifests) {
    for (const guideline of manifest.prompt?.guidelines ?? []) {
      const trimmed = guideline.trim()
      if (trimmed) guidelines.add(trimmed)
    }
  }
  return Array.from(guidelines).map((item) => `- ${item}`).join('\n')
}

function profileInstruction(profile: DoiyPromptProfile): string {
  switch (profile) {
    case 'query':
      return '若知识库引用存在，必须优先基于引用内容回答；回答中不要编造未命中的事实，依据不足时明确说明。'
    case 'wiki':
      return '你负责维护 Doiy Wiki，写入前先读取现有页面，保持页面简洁、可追溯、避免重复。'
    case 'ai-edit':
      return '你负责编辑当前文档，只通过注册的文档编辑工具修改内容，并遵守工具返回的验证结果。'
    case 'chat':
      return '你是 Doiy 工作台里的对话助手，根据当前上下文和工具结果帮助用户推进任务。'
  }
}

export function buildDoiySystemPrompt(input: DoiyPromptBuilderInput): string {
  const base = input.systemPromptOverride?.trim()
  if (base) {
    return input.systemPromptAppend?.trim()
      ? `${base}\n\n${input.systemPromptAppend.trim()}`
      : base
  }

  const hasWriteTools = input.manifests.some((manifest) => manifest.category === 'write' || manifest.category === 'run')
  const guidelineBlock = buildPromptGuidelines(input.manifests)
  const prompt = [
    '你是 Doiy Agent。',
    profileInstruction(input.profile),
    '可用工具：',
    buildToolPrompt(input.manifests),
    hasWriteTools
      ? '你可以使用写入或执行类工具推进任务，但必须谨慎处理用户意图、路径和工具审批。'
      : '本轮以只读和检索为主，不能声称已执行写入操作。',
    'Skill 链路规则：Skill 是本地文件夹。若用户点名或任务明显匹配某个 Skill，必须先调用 skill_use 加载该 Skill；如果当前 prompt 已包含 <doiy_skills> 或 <skill> 块，则说明 Skill 已加载，直接依据其中的 SKILL.md 使用 read/glob/rg、skill_action_run 或 shell 等工具继续。不要只口头提到 Skill，也不要绕过已加载的 Skill 指令直接执行 shell。',
    '生成 PDF、HTML、图片、表格或其他文件产物时，必须在 .doiy/runtime/artifacts/skills 下创建真实文件；不要把最终产物放在工作区根目录，也不要用 note_write 或 knowledge_create 保存中间 HTML、临时文件或最终产物。note_write 只用于用户明确要求创建/更新笔记。',
    '运行 Skill 脚本时，如果 runtimeManifest.actions 有合适动作，优先用 skill_action_run，并只传脚本参数 args，不要把 python/node/bash 或 entrypoint 放进 args。没有合适 action 时再用 shell；需要隔离执行、安装依赖或使用容器预置能力时，必须设置 envProfile="sandbox"，它会在受控运行容器中执行，不要把依赖安装到宿主系统。若缺少 Python 包，用 shell envProfile="sandbox" 执行 python -m pip install ... 安装到容器后重试；若缺少其他语言包，用对应包管理器安装到容器或工作区。若缺少原生库，更新并重建 sandbox 镜像，不要安装到宿主系统。命令报错时根据 stderr/stdout 调整路径、参数或依赖安装步骤继续推进。',
    'shell 命令可能 30 秒软超时并返回 processId；这表示进程仍在运行。先用 shell action="observe" 查看 stdout/stderr 和完成状态，再决定继续等待、终止或调整命令，避免重复启动同一长任务。若 shell 结果 ok=false、failed=true 或 exitCode 非 0，必须把该步骤视为失败。',
    '交付文件前必须用 shell/read 验证目标文件真实存在、大小合理，并确认工具返回 artifacts 中包含最终文件；如果 PDF 没生成，不要声称完成 PDF，只能说明已生成的替代产物和失败原因。',
    guidelineBlock ? `工具使用补充：\n${guidelineBlock}` : '',
    '回答尽量简洁，中文输出。',
    buildAvailableSkillsPrompt(),
  ].filter(Boolean).join('\n')

  return input.systemPromptAppend?.trim()
    ? `${prompt}\n\n${input.systemPromptAppend.trim()}`
    : prompt
}
