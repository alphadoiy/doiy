import type { AgentTool } from '@mariozechner/pi-agent-core'
import type { HybridSearchService } from '../../retrieval/HybridSearchService'
import { createDefaultToolRegistry, doiyToolManifests } from './manifests'
import { createReadTool } from './readTool'
import { createGlobTool } from './globTool'
import { createRgTool } from './rgTool'
import { createWebFetchTool } from './webFetchTool'
import { createKnowledgeSearchTool } from './knowledgeSearchTool'
import { createMemoryGetTool } from './memoryGetTool'
import { createMemorySearchTool } from './memorySearchTool'
import { createMemoryWriteTool } from './memoryWriteTool'
import { createNoteReadTool } from './noteReadTool'
import { createNoteWriteTool } from './noteWriteTool'
import { createKnowledgeCreateTool } from './knowledgeCreateTool'
import { createShellKillTool, createShellOutputTool, createShellTool } from './shellTool'
import { createSkillActivateTool, createSkillCreateTool, createSkillImportZipTool, createSkillReadResourceTool } from './skillTools'
import { createWikiListTool } from './wikiListTool'
import { createWikiReadTool } from './wikiReadTool'
import { createWikiWriteTool } from './wikiWriteTool'
import { createWikiDeleteTool } from './wikiDeleteTool'
import { createKnowledgeCreatePrepareTool, createNoteWritePrepareTool } from './writePrepareTools'
export type { DoiyToolFactoryContext, DoiyToolManifest } from './registry'
export { DoiyToolRegistry } from './registry'
export { createDefaultToolRegistry, doiyToolManifests }

export type BuildAgentToolsOptions = {
  enableWriteTools?: boolean
  enableSkillTools?: boolean
  operationId?: string
  getSearchService?: () => HybridSearchService
}

export interface BuildWikiToolsOptions {
  allowWrite?: boolean
}

/**
 * Build all Doiy agent tools for a given set of workspace roots.
 *
 * Read-only tools are always included. Write tools (note_write, knowledge_create,
 * shell) are included only when explicitly enabled via options.
 */
export function buildAgentTools(roots: string[], options?: BuildAgentToolsOptions): AgentTool[] {
  return createDefaultToolRegistry().createTools({
    enableWriteTools: options?.enableWriteTools,
    enableSkillTools: options?.enableSkillTools,
    getSearchService: options?.getSearchService,
    operationId: options?.operationId,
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
export { createMemoryGetTool } from './memoryGetTool'
export { createMemorySearchTool } from './memorySearchTool'
export { createMemoryWriteTool } from './memoryWriteTool'
export { createNoteReadTool } from './noteReadTool'
export { createNoteWriteTool } from './noteWriteTool'
export { createKnowledgeCreateTool } from './knowledgeCreateTool'
export { createKnowledgeCreatePrepareTool, createNoteWritePrepareTool } from './writePrepareTools'
export { createShellKillTool, createShellOutputTool, createShellTool } from './shellTool'
export { createSkillActivateTool, createSkillCreateTool, createSkillImportZipTool, createSkillReadResourceTool } from './skillTools'
export { createWikiListTool } from './wikiListTool'
export { createWikiReadTool } from './wikiReadTool'
export { createWikiWriteTool } from './wikiWriteTool'
export { createWikiDeleteTool } from './wikiDeleteTool'
