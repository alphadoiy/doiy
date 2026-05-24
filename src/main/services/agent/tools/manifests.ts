import type { AgentTool } from '@mariozechner/pi-agent-core'
import { createGlobTool } from './globTool'
import { createKnowledgeCreateTool } from './knowledgeCreateTool'
import { createKnowledgeSearchTool } from './knowledgeSearchTool'
import { createMemoryGetTool } from './memoryGetTool'
import { createMemorySearchTool } from './memorySearchTool'
import { createMemoryWriteTool } from './memoryWriteTool'
import { createNoteReadTool } from './noteReadTool'
import { createNoteWriteTool } from './noteWriteTool'
import { createReadTool } from './readTool'
import { createRgTool } from './rgTool'
import { createShellKillTool, createShellOutputTool, createShellTool } from './shellTool'
import { createSkillActivateTool, createSkillCreateTool, createSkillImportZipTool, createSkillReadResourceTool, createSkillSearchTool } from './skillTools'
import { createWebFetchTool } from './webFetchTool'
import { createWikiDeleteTool } from './wikiDeleteTool'
import { createWikiListTool } from './wikiListTool'
import { createWikiReadTool } from './wikiReadTool'
import { createWikiWriteTool } from './wikiWriteTool'
import { createKnowledgeCreatePrepareTool, createNoteWritePrepareTool } from './writePrepareTools'
import { createToolManifest, DoiyToolRegistry, type DoiyToolFactoryContext, type DoiyToolManifest } from './registry'

function writeEnabled(context: DoiyToolFactoryContext): boolean {
  return context.enableWriteTools === true
}

function wikiWriteEnabled(context: DoiyToolFactoryContext): boolean {
  return context.allowWikiWrite === true
}

function skillToolsEnabled(context: DoiyToolFactoryContext): boolean {
  return context.enableSkillTools === true
}

function maybeTool(enabled: boolean, create: () => AgentTool): AgentTool | null {
  return enabled ? create() : null
}

export const doiyToolManifests: DoiyToolManifest[] = [
  createToolManifest({
    category: 'read',
    create: (context) => createReadTool(context.roots),
    description: 'Read UTF-8 text files inside approved workspace roots.',
    display: { title: '读取文件', variant: 'read' },
    enabledByDefault: true,
    executionScope: 'main',
    humanIntervention: 'never',
    name: 'read',
    riskLevel: 'safe',
    title: 'Read File',
  }),
  createToolManifest({
    category: 'search',
    create: (context) => createGlobTool(context.roots),
    description: 'Find files by glob pattern inside approved workspace roots.',
    display: { title: '查找文件', variant: 'search' },
    enabledByDefault: true,
    executionScope: 'main',
    humanIntervention: 'never',
    name: 'glob',
    riskLevel: 'safe',
    title: 'Find Files',
  }),
  createToolManifest({
    category: 'search',
    create: (context) => createRgTool(context.roots),
    description: 'Search file contents inside approved workspace roots.',
    display: { title: '搜索内容', variant: 'search' },
    enabledByDefault: true,
    executionScope: 'main',
    humanIntervention: 'never',
    name: 'rg',
    riskLevel: 'safe',
    title: 'Search Content',
  }),
  createToolManifest({
    category: 'web',
    create: () => createWebFetchTool(),
    description: 'Fetch an HTTP or HTTPS page and return trimmed text.',
    display: { title: '获取网页', variant: 'web' },
    enabledByDefault: true,
    executionScope: 'main',
    humanIntervention: 'never',
    name: 'web_fetch',
    riskLevel: 'safe',
    title: 'Fetch Web Page',
  }),
  createToolManifest({
    category: 'note',
    create: () => createNoteReadTool(),
    description: 'List notes or read a note by id.',
    display: { title: '读取笔记', variant: 'read' },
    enabledByDefault: true,
    executionScope: 'main',
    humanIntervention: 'never',
    name: 'note_read',
    riskLevel: 'safe',
    title: '读取笔记',
  }),
  createToolManifest({
    category: 'knowledge',
    create: (context) => context.getSearchService ? createKnowledgeSearchTool(context.getSearchService) : null,
    description: 'Search the local knowledge base with hybrid retrieval.',
    display: { title: '搜索知识库', variant: 'search' },
    enabledByDefault: true,
    executionScope: 'main',
    humanIntervention: 'never',
    name: 'knowledge_search',
    riskLevel: 'safe',
    title: '搜索知识库',
  }),
  createToolManifest({
    category: 'memory',
    create: () => createMemorySearchTool(),
    description: 'Search persistent memory for preferences, decisions, and durable context.',
    display: { title: '搜索记忆', variant: 'search' },
    enabledByDefault: true,
    executionScope: 'main',
    humanIntervention: 'never',
    name: 'memory_search',
    riskLevel: 'safe',
    title: '搜索记忆',
  }),
  createToolManifest({
    category: 'memory',
    create: () => createMemoryGetTool(),
    description: 'Read a persistent memory item by id.',
    display: { title: '读取记忆', variant: 'read' },
    enabledByDefault: true,
    executionScope: 'main',
    humanIntervention: 'never',
    name: 'memory_get',
    riskLevel: 'safe',
    title: '读取记忆',
  }),
  createToolManifest({
    category: 'skill',
    create: (context) => maybeTool(skillToolsEnabled(context), createSkillActivateTool),
    description: 'Activate reusable Doiy skill instructions by name or identifier.',
    display: { defaultExpanded: true, title: '激活 Skill', variant: 'generic' },
    enabledByDefault: true,
    executionScope: 'main',
    humanIntervention: 'never',
    name: 'skill_activate',
    riskLevel: 'safe',
    title: '激活 Skill',
  }),
  createToolManifest({
    category: 'skill',
    create: (context) => maybeTool(skillToolsEnabled(context), createSkillSearchTool),
    description: 'Search enabled Doiy skills and return compact metadata for lazy activation.',
    display: { title: '搜索 Skill', variant: 'search' },
    enabledByDefault: true,
    executionScope: 'main',
    humanIntervention: 'never',
    name: 'skill_search',
    riskLevel: 'safe',
    title: '搜索 Skill',
  }),
  createToolManifest({
    category: 'skill',
    create: (context) => maybeTool(skillToolsEnabled(context), createSkillReadResourceTool),
    description: 'Read reference files attached to an activated skill.',
    display: { title: '读取 Skill 参考', variant: 'read' },
    enabledByDefault: true,
    executionScope: 'main',
    humanIntervention: 'never',
    name: 'skill_read_resource',
    riskLevel: 'safe',
    title: '读取 Skill 参考',
  }),
  createToolManifest({
    category: 'skill',
    create: (context) => maybeTool(skillToolsEnabled(context) && writeEnabled(context), createSkillCreateTool),
    description: 'Install a Doiy skill from generated SKILL.md content.',
    display: { defaultExpanded: true, title: '安装 Skill', variant: 'write' },
    enabledByDefault: true,
    executionScope: 'main',
    humanIntervention: 'required',
    name: 'skill_create',
    riskLevel: 'review',
    title: '安装 Skill',
  }),
  createToolManifest({
    category: 'skill',
    create: (context) => maybeTool(skillToolsEnabled(context) && writeEnabled(context), createSkillImportZipTool),
    description: 'Install a Doiy skill from a local ZIP file path.',
    display: { defaultExpanded: true, title: '导入 Skill ZIP', variant: 'write' },
    enabledByDefault: true,
    executionScope: 'main',
    humanIntervention: 'required',
    name: 'skill_import_zip',
    riskLevel: 'review',
    title: '导入 Skill ZIP',
  }),
  createToolManifest({
    category: 'write',
    create: (context) => maybeTool(writeEnabled(context), createNoteWritePrepareTool),
    description: 'Ask user permission before preparing note write content.',
    display: { defaultExpanded: true, title: '准备写入笔记', variant: 'write' },
    enabledByDefault: true,
    executionScope: 'main',
    humanIntervention: 'required',
    name: 'note_write_prepare',
    riskLevel: 'review',
    title: '准备写入笔记',
  }),
  createToolManifest({
    category: 'knowledge',
    create: (context) => maybeTool(writeEnabled(context), createKnowledgeCreatePrepareTool),
    description: 'Ask user permission before preparing knowledge document content.',
    display: { defaultExpanded: true, title: '准备创建知识库文档', variant: 'write' },
    enabledByDefault: true,
    executionScope: 'main',
    humanIntervention: 'required',
    name: 'knowledge_create_prepare',
    riskLevel: 'review',
    title: '准备创建知识库文档',
  }),
  createToolManifest({
    category: 'write',
    create: (context) => maybeTool(writeEnabled(context), createNoteWriteTool),
    description: 'Create or update notes with an approvalToken returned by note_write_prepare.',
    display: { defaultExpanded: true, title: '写入笔记', variant: 'write' },
    enabledByDefault: true,
    executionScope: 'main',
    humanIntervention: 'never',
    name: 'note_write',
    riskLevel: 'review',
    title: '写入笔记',
  }),
  createToolManifest({
    category: 'knowledge',
    create: (context) => maybeTool(writeEnabled(context), createKnowledgeCreateTool),
    description: 'Create a markdown document in the knowledge base with an approvalToken returned by knowledge_create_prepare.',
    display: { defaultExpanded: true, title: '创建知识库文档', variant: 'write' },
    enabledByDefault: true,
    executionScope: 'main',
    humanIntervention: 'never',
    name: 'knowledge_create',
    riskLevel: 'review',
    title: '创建知识库文档',
  }),
  createToolManifest({
    category: 'memory',
    create: (context) => maybeTool(writeEnabled(context), createMemoryWriteTool),
    description: 'Create a durable memory item after user review.',
    display: { defaultExpanded: true, title: '写入记忆', variant: 'write' },
    enabledByDefault: true,
    executionScope: 'main',
    humanIntervention: 'required',
    name: 'memory_write',
    riskLevel: 'review',
    title: '写入记忆',
  }),
  createToolManifest({
    category: 'run',
    create: (context) => maybeTool(writeEnabled(context), () => createShellTool(context.roots, context.operationId)),
    description: 'Execute a shell command in an approved workspace directory.',
    display: { defaultExpanded: true, title: '执行命令', variant: 'run' },
    enabledByDefault: true,
    executionScope: 'main',
    humanIntervention: 'always',
    name: 'shell',
    riskLevel: 'dangerous',
    title: '执行命令',
  }),
  createToolManifest({
    category: 'run',
    create: (context) => maybeTool(writeEnabled(context), () => createShellOutputTool(context.roots, context.operationId)),
    description: 'Read incremental output from a background shell command.',
    display: { defaultExpanded: true, title: '读取命令输出', variant: 'run' },
    enabledByDefault: true,
    executionScope: 'main',
    humanIntervention: 'never',
    name: 'shell_output',
    riskLevel: 'safe',
    title: '读取命令输出',
  }),
  createToolManifest({
    category: 'run',
    create: (context) => maybeTool(writeEnabled(context), () => createShellKillTool(context.roots, context.operationId)),
    description: 'Kill a background shell command.',
    display: { defaultExpanded: true, title: '终止命令', variant: 'run' },
    enabledByDefault: true,
    executionScope: 'main',
    humanIntervention: 'required',
    name: 'shell_kill',
    riskLevel: 'review',
    title: '终止命令',
  }),
  createToolManifest({
    category: 'wiki',
    create: () => createWikiListTool(),
    description: 'List wiki pages.',
    display: { title: '列出 Wiki 页面', variant: 'read' },
    enabledByDefault: false,
    executionScope: 'main',
    humanIntervention: 'never',
    name: 'wiki_list',
    riskLevel: 'safe',
    title: '列出 Wiki 页面',
  }),
  createToolManifest({
    category: 'wiki',
    create: () => createWikiReadTool(),
    description: 'Read a wiki page by slug.',
    display: { title: '读取 Wiki 页面', variant: 'read' },
    enabledByDefault: false,
    executionScope: 'main',
    humanIntervention: 'never',
    name: 'wiki_read',
    riskLevel: 'safe',
    title: '读取 Wiki 页面',
  }),
  createToolManifest({
    category: 'wiki',
    create: (context) => maybeTool(wikiWriteEnabled(context), createWikiWriteTool),
    description: 'Create or update a wiki page by slug.',
    display: { defaultExpanded: true, title: '写入 Wiki 页面', variant: 'write' },
    enabledByDefault: false,
    executionScope: 'main',
    humanIntervention: 'required',
    name: 'wiki_write',
    riskLevel: 'review',
    title: '写入 Wiki 页面',
  }),
  createToolManifest({
    category: 'wiki',
    create: (context) => maybeTool(wikiWriteEnabled(context), createWikiDeleteTool),
    description: 'Delete a wiki page by slug.',
    display: { defaultExpanded: true, title: '删除 Wiki 页面', variant: 'write' },
    enabledByDefault: false,
    executionScope: 'main',
    humanIntervention: 'always',
    name: 'wiki_delete',
    riskLevel: 'dangerous',
    title: '删除 Wiki 页面',
  }),
]

export function createDefaultToolRegistry(): DoiyToolRegistry {
  const registry = new DoiyToolRegistry()
  for (const manifest of doiyToolManifests) registry.register(manifest)
  return registry
}
