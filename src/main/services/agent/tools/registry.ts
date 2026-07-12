import type { AgentTool } from '@earendil-works/pi-agent-core'
import type {
  DoiyHumanInterventionPolicy,
  DoiyToolCategory,
  DoiyToolDisplay,
  DoiyToolExecutionScope,
  DoiyToolRiskLevel,
} from '../types'
import type { HybridSearchService } from '../../retrieval/HybridSearchService'

export interface DoiyToolFactoryContext {
  roots: string[]
  operationId?: string
  enableWriteTools?: boolean
  allowedWriteTools?: string[]
  allowWikiWrite?: boolean
  enableSkillTools?: boolean
  getSearchService?: () => HybridSearchService
}

export interface DoiyToolManifest {
  name: string
  title: string
  description: string
  prompt?: {
    guidelines?: string[]
    snippet?: string
  }
  category: DoiyToolCategory
  riskLevel: DoiyToolRiskLevel
  humanIntervention: DoiyHumanInterventionPolicy
  executionScope: DoiyToolExecutionScope
  enabledByDefault: boolean
  display: DoiyToolDisplay
  create: (context: DoiyToolFactoryContext) => AgentTool | null
}

export class DoiyToolRegistry {
  private readonly manifests = new Map<string, DoiyToolManifest>()

  register(manifest: DoiyToolManifest): void {
    if (this.manifests.has(manifest.name)) {
      throw new Error(`Duplicate Doiy tool manifest: ${manifest.name}`)
    }
    this.manifests.set(manifest.name, manifest)
  }

  get(name: string): DoiyToolManifest | undefined {
    return this.manifests.get(name)
  }

  list(): DoiyToolManifest[] {
    return Array.from(this.manifests.values())
  }

  createTools(context: DoiyToolFactoryContext, names?: string[]): AgentTool[] {
    const manifests = names
      ? names.map((name) => this.manifests.get(name)).filter((item): item is DoiyToolManifest => Boolean(item))
      : this.list().filter((manifest) => manifest.enabledByDefault)

    const tools: AgentTool[] = []
    for (const manifest of manifests) {
      const tool = manifest.create(context)
      if (tool) tools.push(tool)
    }
    return tools
  }
}

export function createToolManifest(input: DoiyToolManifest): DoiyToolManifest {
  return input
}
