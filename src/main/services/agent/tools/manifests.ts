import type { AgentTool } from '@earendil-works/pi-agent-core'
import { createGlobTool } from './globTool'
import { createKnowledgeCreateTool } from './knowledgeCreateTool'
import { createKnowledgeSearchTool } from './knowledgeSearchTool'
import { createNoteReadTool } from './noteReadTool'
import { createNoteWriteTool } from './noteWriteTool'
import { createReadTool } from './readTool'
import { createRgTool } from './rgTool'
import { createArchiveInspectTool, createResourceDownloadTool } from './resourceTools'
import { createShellTool } from './shellTool'
import { createSkillCreateTool, createSkillImportZipTool, createSkillInstallFromUrlTool, createSkillListTool, createSkillReadTool, createSkillToggleTool, createSkillUpdateTool } from './skillTools'
import { createWebFetchTool } from './webFetchTool'
import { createWikiDeleteTool } from './wikiDeleteTool'
import { createWikiListTool } from './wikiListTool'
import { createWikiReadTool } from './wikiReadTool'
import { createWikiWriteTool } from './wikiWriteTool'
import { createToolManifest, DoiyToolRegistry, type DoiyToolFactoryContext, type DoiyToolManifest } from './registry'

function writeEnabled(context: DoiyToolFactoryContext, toolName: string): boolean {
  return context.enableWriteTools === true || context.allowedWriteTools?.includes(toolName) === true
}

function wikiWriteEnabled(context: DoiyToolFactoryContext): boolean {
  return context.allowWikiWrite === true
}

function maybeTool(enabled: boolean, create: () => AgentTool): AgentTool | null {
  return enabled ? create() : null
}

export const doiyToolManifests: DoiyToolManifest[] = [
  createToolManifest({
    category: 'read',
    create: (context) => createReadTool(context.roots),
    description: 'Read UTF-8 text files inside approved workspace roots. Directory inputs return a compact listing and routing guidance.',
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
    description: 'Find files by glob pattern inside approved workspace roots. Use this for recursive directory discovery before reading specific files.',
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
    category: 'web',
    create: (context) => maybeTool(writeEnabled(context, 'resource_download'), createResourceDownloadTool),
    description: 'Download an HTTP or HTTPS resource into the workspace downloads folder.',
    display: { defaultExpanded: true, title: '下载资源', variant: 'web' },
    enabledByDefault: true,
    executionScope: 'main',
    humanIntervention: 'required',
    name: 'resource_download',
    riskLevel: 'review',
    title: '下载资源',
  }),
  createToolManifest({
    category: 'read',
    create: (context) => createArchiveInspectTool(context.roots),
    description: 'Inspect a zip archive inside the workspace and detect SKILL.md candidates.',
    display: { title: '解析归档', variant: 'read' },
    enabledByDefault: true,
    executionScope: 'main',
    humanIntervention: 'never',
    name: 'archive_inspect',
    riskLevel: 'safe',
    title: '解析归档',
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
    category: 'write',
    create: (context) => maybeTool(writeEnabled(context, 'note_write'), createNoteWriteTool),
    description: 'Create or update notes.',
    display: { defaultExpanded: true, title: '写入笔记', variant: 'write' },
    enabledByDefault: true,
    executionScope: 'main',
    humanIntervention: 'required',
    name: 'note_write',
    riskLevel: 'review',
    title: '写入笔记',
  }),
  createToolManifest({
    category: 'knowledge',
    create: (context) => maybeTool(writeEnabled(context, 'knowledge_create'), createKnowledgeCreateTool),
    description: 'Create a markdown document in the knowledge base.',
    display: { defaultExpanded: true, title: '创建知识库文档', variant: 'write' },
    enabledByDefault: true,
    executionScope: 'main',
    humanIntervention: 'required',
    name: 'knowledge_create',
    riskLevel: 'review',
    title: '创建知识库文档',
  }),
  createToolManifest({
    category: 'run',
    create: (context) => maybeTool(writeEnabled(context, 'shell'), () => createShellTool(context.roots)),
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
    category: 'memory',
    create: () => createSkillListTool(),
    description: 'List app-managed workspace skills before referencing an installed skill by name or slug.',
    display: { title: '列出 Skills', variant: 'read' },
    enabledByDefault: true,
    executionScope: 'main',
    humanIntervention: 'never',
    name: 'skill_list',
    riskLevel: 'safe',
    title: '列出 Skills',
  }),
  createToolManifest({
    category: 'memory',
    create: () => createSkillReadTool(),
    description: 'Read an app-managed workspace skill by slug. Returns SKILL.md and file list; scripts should be run with shell.',
    display: { title: '读取 Skill', variant: 'read' },
    enabledByDefault: true,
    executionScope: 'main',
    humanIntervention: 'never',
    name: 'skill_read',
    riskLevel: 'safe',
    title: '读取 Skill',
  }),
  createToolManifest({
    category: 'write',
    create: (context) => maybeTool(writeEnabled(context, 'skill_create'), createSkillCreateTool),
    description: 'Create a local workspace skill folder.',
    display: { defaultExpanded: true, title: '创建 Skill', variant: 'write' },
    enabledByDefault: true,
    executionScope: 'main',
    humanIntervention: 'required',
    name: 'skill_create',
    riskLevel: 'review',
    title: '创建 Skill',
  }),
  createToolManifest({
    category: 'write',
    create: (context) => maybeTool(writeEnabled(context, 'skill_update'), createSkillUpdateTool),
    description: 'Update a local workspace skill.',
    display: { defaultExpanded: true, title: '更新 Skill', variant: 'write' },
    enabledByDefault: true,
    executionScope: 'main',
    humanIntervention: 'required',
    name: 'skill_update',
    riskLevel: 'review',
    title: '更新 Skill',
  }),
  createToolManifest({
    category: 'write',
    create: (context) => maybeTool(writeEnabled(context, 'skill_toggle'), createSkillToggleTool),
    description: 'Enable or disable a local workspace skill.',
    display: { defaultExpanded: true, title: '开关 Skill', variant: 'write' },
    enabledByDefault: true,
    executionScope: 'main',
    humanIntervention: 'required',
    name: 'skill_toggle',
    riskLevel: 'review',
    title: '开关 Skill',
  }),
  createToolManifest({
    category: 'write',
    create: (context) => maybeTool(writeEnabled(context, 'skill_import_zip'), () => createSkillImportZipTool(context.roots)),
    description: 'Import local zip packages containing SKILL.md into workspace skills.',
    display: { defaultExpanded: true, title: '导入 Skill Zip', variant: 'write' },
    enabledByDefault: true,
    executionScope: 'main',
    humanIntervention: 'required',
    name: 'skill_import_zip',
    riskLevel: 'review',
    title: '导入 Skill Zip',
  }),
  createToolManifest({
    category: 'write',
    create: (context) => maybeTool(writeEnabled(context, 'skill_install_from_url'), createSkillInstallFromUrlTool),
    description: 'Download a zip package from URL and install contained skills.',
    display: { defaultExpanded: true, title: '从 URL 安装 Skill', variant: 'write' },
    enabledByDefault: true,
    executionScope: 'main',
    humanIntervention: 'required',
    name: 'skill_install_from_url',
    riskLevel: 'review',
    title: '从 URL 安装 Skill',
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
