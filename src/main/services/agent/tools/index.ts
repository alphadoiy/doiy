import type { AgentTool } from '@mariozechner/pi-agent-core'
import { createReadTool } from './readTool'
import { createGlobTool } from './globTool'
import { createRgTool } from './rgTool'
import { createWebFetchTool } from './webFetchTool'

/**
 * Build all Doiy agent tools for a given set of workspace roots.
 *
 * Each tool implements the pi-agent-core `AgentTool` interface, including
 * both the schema (for the LLM) and the `execute` function (for the runtime).
 */
export function buildAgentTools(roots: string[]): AgentTool[] {
  return [
    createReadTool(roots),
    createGlobTool(roots),
    createRgTool(roots),
    createWebFetchTool(),
  ]
}

export { createReadTool } from './readTool'
export { createGlobTool } from './globTool'
export { createRgTool } from './rgTool'
export { createWebFetchTool } from './webFetchTool'
