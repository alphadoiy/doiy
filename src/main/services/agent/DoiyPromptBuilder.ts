import { buildAvailableSkillsPrompt } from '../skills'
import { buildDoiyOperationalPromptRules } from './DoiyPromptRules'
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
    ...buildDoiyOperationalPromptRules({
      artifactRule: 'generic',
      deliveryVerification: 'full',
      shellTimeout: true,
      skillRuntimeRule: 'generic',
      strictSkillChain: true,
    }),
    guidelineBlock ? `工具使用补充：\n${guidelineBlock}` : '',
    '回答尽量简洁，中文输出。',
    buildAvailableSkillsPrompt(),
  ].filter(Boolean).join('\n')

  return input.systemPromptAppend?.trim()
    ? `${prompt}\n\n${input.systemPromptAppend.trim()}`
    : prompt
}
