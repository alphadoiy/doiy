export const DEFAULT_SKILL_WORKSPACE_ID = 'default'

export type AgentSkillSource = 'builtin' | 'user' | 'zip'

export interface AgentSkillManifest {
  author?: string | { name: string; url?: string }
  description: string
  identifier?: string
  license?: string
  name: string
  permissions?: string[]
  repository?: string
  sourceUrl?: string
  version?: string
  [key: string]: unknown
}

export interface AgentSkillResourceMeta {
  path: string
  size: number
  fileType: string
}

export interface AgentSkill {
  id: string
  workspaceId: string
  identifier: string
  name: string
  description: string
  source: AgentSkillSource
  storagePath: string
  manifest: AgentSkillManifest
  contentPath: string
  resources: AgentSkillResourceMeta[]
  sourceZipPath?: string | null
  zipHash?: string | null
  enabled: boolean
  createdAt: number
  updatedAt: number
  accessedAt?: number | null
}

export interface AgentSkillDetail extends AgentSkill {
  content: string
}

export interface CreateAgentSkillInput {
  workspaceId?: string
  identifier?: string
  name: string
  description: string
  content: string
}

export interface UpdateAgentSkillInput {
  id: string
  name?: string
  description?: string
  content?: string
  enabled?: boolean
}

export interface ImportAgentSkillZipInput {
  workspaceId?: string
  zipPath: string
}

export interface ImportAgentSkillZipResult {
  skill: AgentSkillDetail
  status: 'created'
}

export interface AgentSkillActivation {
  skill: AgentSkillDetail
  hasResources: boolean
}

export interface AgentSkillSearchResult {
  id: string
  identifier: string
  name: string
  description: string
  source: AgentSkillSource
  resources: AgentSkillResourceMeta[]
  score: number
  updatedAt: number
  accessedAt?: number | null
}
