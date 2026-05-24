import { dialog } from 'electron'
import {
  createUserSkillBundle,
  deleteSkillBundle,
  importSkillZip,
  readSkillContent,
  readSkillResource,
  updateSkillContent,
} from './SkillStorageService'
import { normalizeSkillIdentifier, parseSkillManifest } from './SkillManifestParser'
import { SkillRepository } from './SkillRepository'
import type {
  AgentSkill,
  AgentSkillActivation,
  AgentSkillDetail,
  AgentSkillSearchResult,
  CreateAgentSkillInput,
  ImportAgentSkillZipInput,
  ImportAgentSkillZipResult,
  UpdateAgentSkillInput,
} from './types'
import { DEFAULT_SKILL_WORKSPACE_ID as DEFAULT_WORKSPACE } from './types'

const repository = new SkillRepository()

function workspaceOrDefault(workspaceId?: string): string {
  return workspaceId?.trim() || DEFAULT_WORKSPACE
}

function withContent(skill: AgentSkill): AgentSkillDetail {
  return {
    ...skill,
    content: readSkillContent(skill.storagePath, skill.contentPath),
  }
}

function tokenize(value: string): string[] {
  return value
    .toLowerCase()
    .split(/[^a-z0-9\u4e00-\u9fff]+/g)
    .map((item) => item.trim())
    .filter((item) => item.length > 1)
}

function scoreSkill(skill: AgentSkill, query: string): number {
  const normalizedQuery = query.trim().toLowerCase()
  if (!normalizedQuery) return skill.accessedAt ? 0.2 : 0.1
  const haystack = `${skill.identifier}\n${skill.name}\n${skill.description}`.toLowerCase()
  let score = 0
  if (skill.identifier.toLowerCase() === normalizedQuery) score += 12
  if (skill.name.toLowerCase() === normalizedQuery) score += 10
  if (skill.identifier.toLowerCase().includes(normalizedQuery)) score += 6
  if (skill.name.toLowerCase().includes(normalizedQuery)) score += 5
  if (skill.description.toLowerCase().includes(normalizedQuery)) score += 3
  for (const token of tokenize(normalizedQuery)) {
    if (skill.identifier.toLowerCase().includes(token)) score += 4
    if (skill.name.toLowerCase().includes(token)) score += 3
    if (skill.description.toLowerCase().includes(token)) score += 1
    if (haystack.includes(token)) score += 0.25
  }
  if (skill.accessedAt) score += 0.15
  return score
}

function toSearchResult(skill: AgentSkill, score: number): AgentSkillSearchResult {
  return {
    accessedAt: skill.accessedAt,
    description: skill.description,
    id: skill.id,
    identifier: skill.identifier,
    name: skill.name,
    resources: skill.resources,
    score,
    source: skill.source,
    updatedAt: skill.updatedAt,
  }
}

export function listSkills(workspaceId?: string): AgentSkill[] {
  return repository.list(workspaceOrDefault(workspaceId))
}

export function searchSkills(input: {
  query: string
  limit?: number
  workspaceId?: string
}): AgentSkillSearchResult[] {
  const limit = Math.max(1, Math.min(Math.floor(input.limit ?? 12), 50))
  return listSkills(input.workspaceId)
    .filter((skill) => skill.enabled)
    .map((skill) => toSearchResult(skill, scoreSkill(skill, input.query)))
    .filter((skill) => input.query.trim() ? skill.score > 0 : true)
    .sort((a, b) => b.score - a.score || b.updatedAt - a.updatedAt || a.name.localeCompare(b.name))
    .slice(0, limit)
}

export function getSkill(id: string): AgentSkillDetail | null {
  const skill = repository.getById(id)
  return skill ? withContent(skill) : null
}

export function createSkill(input: CreateAgentSkillInput): AgentSkillDetail {
  const workspaceId = workspaceOrDefault(input.workspaceId)
  const manifest = parseSkillManifest({
    fallbackName: input.name,
    skillMarkdown: input.content,
  })
  const identifier = normalizeSkillIdentifier(input.identifier ?? manifest.identifier ?? input.name)
  if (repository.getByIdentifier(workspaceId, identifier)) {
    throw new Error(`Skill already exists in this workspace: ${identifier}`)
  }
  const bundle = createUserSkillBundle({ content: input.content, workspaceId })
  try {
    const skill = repository.insert({
      contentPath: bundle.contentPath,
      description: input.description.trim() || manifest.description,
      id: bundle.id,
      identifier,
      manifest: { ...manifest, description: input.description.trim() || manifest.description, identifier, name: input.name.trim() || manifest.name },
      name: input.name.trim() || manifest.name,
      resources: bundle.resources,
      source: 'user',
      storagePath: bundle.relativeStoragePath,
      workspaceId,
    })
    return withContent(skill)
  } catch (error) {
    deleteSkillBundle(bundle.relativeStoragePath)
    throw error
  }
}

export function updateSkill(input: UpdateAgentSkillInput): AgentSkillDetail {
  const current = repository.getById(input.id)
  if (!current) throw new Error('Skill not found.')
  let manifest = current.manifest
  if (typeof input.content === 'string') {
    updateSkillContent(current.storagePath, current.contentPath, input.content)
    manifest = {
      ...parseSkillManifest({
        fallbackName: input.name ?? current.name,
        manifestJson: JSON.stringify(current.manifest),
        skillMarkdown: input.content,
      }),
      identifier: current.identifier,
    }
  }
  const skill = repository.update({
    description: input.description,
    enabled: input.enabled,
    id: input.id,
    manifest,
    name: input.name,
  })
  return withContent(skill)
}

export function deleteSkill(id: string): AgentSkill | null {
  const deleted = repository.delete(id)
  if (deleted) deleteSkillBundle(deleted.storagePath)
  return deleted
}

export async function openSkillZipDialogAndImport(workspaceId?: string): Promise<ImportAgentSkillZipResult | null> {
  const result = await dialog.showOpenDialog({
    filters: [{ extensions: ['zip'], name: 'Skill ZIP' }],
    properties: ['openFile'],
  })
  if (result.canceled || result.filePaths.length === 0) return null
  return importSkillFromZipPath({ workspaceId, zipPath: result.filePaths[0] })
}

export function importSkillFromZipPath(input: ImportAgentSkillZipInput): ImportAgentSkillZipResult {
  const workspaceId = workspaceOrDefault(input.workspaceId)
  const bundle = importSkillZip({ workspaceId, zipPath: input.zipPath })
  const manifest = parseSkillManifest({
    fallbackName: input.zipPath,
    manifestJson: bundle.manifestJson,
    skillMarkdown: bundle.skillMarkdown,
  })
  const identifier = normalizeSkillIdentifier(manifest.identifier ?? manifest.name)
  if (repository.getByIdentifier(workspaceId, identifier)) {
    deleteSkillBundle(bundle.relativeStoragePath)
    throw new Error(`Skill already exists in this workspace: ${identifier}`)
  }
  try {
    const skill = repository.insert({
      contentPath: bundle.contentPath,
      description: manifest.description,
      id: bundle.id,
      identifier,
      manifest: { ...manifest, identifier },
      name: manifest.name,
      resources: bundle.resources,
      source: 'zip',
      sourceZipPath: bundle.sourceZipPath,
      storagePath: bundle.relativeStoragePath,
      workspaceId,
      zipHash: bundle.zipHash,
    })
    return { skill: withContent(skill), status: 'created' }
  } catch (error) {
    deleteSkillBundle(bundle.relativeStoragePath)
    throw error
  }
}

export function activateSkill(name: string, workspaceId?: string): AgentSkillActivation {
  const skill = repository.getByNameOrIdentifier(name, workspaceOrDefault(workspaceId))
  if (!skill) {
    const availableSkills = listSkills(workspaceId)
      .filter((item) => item.enabled)
      .map((item) => ({ description: item.description, identifier: item.identifier, name: item.name }))
    throw new Error(`Skill not found: ${name}. Available skills: ${JSON.stringify(availableSkills)}`)
  }
  repository.markAccessed(skill.id)
  return {
    hasResources: skill.resources.length > 0,
    skill: withContent(skill),
  }
}

export function readResource(input: { idOrIdentifier: string; path: string; workspaceId?: string }): string {
  const skill = repository.getById(input.idOrIdentifier)
    ?? repository.getByNameOrIdentifier(input.idOrIdentifier, workspaceOrDefault(input.workspaceId))
  if (!skill) throw new Error('Skill not found.')
  return readSkillResource(skill.storagePath, input.path)
}
