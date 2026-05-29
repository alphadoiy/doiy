import type { AgentTool } from '@earendil-works/pi-agent-core'
import type { HybridSearchService } from '../../retrieval/HybridSearchService'
import { createDefaultToolRegistry, doiyToolManifests } from './manifests'
import { createReadTool } from './readTool'
import { createGlobTool } from './globTool'
import { createRgTool } from './rgTool'
import { createWebFetchTool } from './webFetchTool'
import { createKnowledgeSearchTool } from './knowledgeSearchTool'
import { createNoteReadTool } from './noteReadTool'
import { createNoteWriteTool } from './noteWriteTool'
import { createKnowledgeCreateTool } from './knowledgeCreateTool'
import { createShellTool } from './shellTool'
import { createArchiveInspectTool, createResourceDownloadTool } from './resourceTools'
import { createSkillCreateTool, createSkillImportZipTool, createSkillInstallFromUrlTool, createSkillListTool, createSkillReadTool, createSkillToggleTool, createSkillUpdateTool } from './skillTools'
import { createWikiListTool } from './wikiListTool'
import { createWikiReadTool } from './wikiReadTool'
import { createWikiWriteTool } from './wikiWriteTool'
import { createWikiDeleteTool } from './wikiDeleteTool'
export type { DoiyToolFactoryContext, DoiyToolManifest } from './registry'
export { DoiyToolRegistry } from './registry'
export { createDefaultToolRegistry, doiyToolManifests }

export type BuildAgentToolsOptions = {
  enableWriteTools?: boolean
  allowedWriteTools?: string[]
  getSearchService?: () => HybridSearchService
}

export interface BuildWikiToolsOptions {
  allowWrite?: boolean
}

/**
 * Build all Doiy agent tools for a given set of workspace roots.
 *
 * Read-only tools are always included. Write tools are included only when all
 * write tools are enabled or when their names are explicitly allowlisted.
 */
export function buildAgentTools(roots: string[], options?: BuildAgentToolsOptions): AgentTool[] {
  return createDefaultToolRegistry().createTools({
    allowedWriteTools: options?.allowedWriteTools,
    enableWriteTools: options?.enableWriteTools,
    getSearchService: options?.getSearchService,
    roots,
  })
}

export function buildWikiTools(options?: BuildWikiToolsOptions): AgentTool[] {
  return createDefaultToolRegistry().createTools(
    {
      allowWikiWrite: options?.allowWrite,
      roots: [],
    },
    ['wiki_list', 'wiki_read', 'wiki_write', 'wiki_delete'],
  )
}

export { createReadTool } from './readTool'
export { createGlobTool } from './globTool'
export { createRgTool } from './rgTool'
export { createWebFetchTool } from './webFetchTool'
export { createKnowledgeSearchTool } from './knowledgeSearchTool'
export { createNoteReadTool } from './noteReadTool'
export { createNoteWriteTool } from './noteWriteTool'
export { createKnowledgeCreateTool } from './knowledgeCreateTool'
export { createShellTool } from './shellTool'
export { createArchiveInspectTool, createResourceDownloadTool } from './resourceTools'
export { createSkillCreateTool, createSkillImportZipTool, createSkillInstallFromUrlTool, createSkillListTool, createSkillReadTool, createSkillToggleTool, createSkillUpdateTool } from './skillTools'
export { createWikiListTool } from './wikiListTool'
export { createWikiReadTool } from './wikiReadTool'
export { createWikiWriteTool } from './wikiWriteTool'
export { createWikiDeleteTool } from './wikiDeleteTool'
