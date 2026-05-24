import { getDatabase } from '../../database'
import type {
  AgentSkill,
  AgentSkillManifest,
  AgentSkillResourceMeta,
  AgentSkillSource,
} from './types'

type SkillRow = {
  id: string
  workspace_id: string
  identifier: string
  name: string
  description: string
  source: string
  storage_path: string
  manifest_json: string
  content_path: string
  resources_json: string
  source_zip_path: string | null
  zip_hash: string | null
  enabled: number
  created_at: number
  updated_at: number
  accessed_at: number | null
}

export interface InsertAgentSkillRecord {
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
}

export interface UpdateAgentSkillRecord {
  id: string
  name?: string
  description?: string
  manifest?: AgentSkillManifest
  enabled?: boolean
}

function parseJson<T>(value: string, fallback: T): T {
  try {
    return JSON.parse(value) as T
  } catch {
    return fallback
  }
}

function rowToSkill(row: SkillRow): AgentSkill {
  return {
    accessedAt: row.accessed_at,
    contentPath: row.content_path,
    createdAt: row.created_at,
    description: row.description,
    enabled: row.enabled === 1,
    id: row.id,
    identifier: row.identifier,
    manifest: parseJson<AgentSkillManifest>(row.manifest_json, {
      description: row.description,
      identifier: row.identifier,
      name: row.name,
    }),
    name: row.name,
    resources: parseJson<AgentSkillResourceMeta[]>(row.resources_json, []),
    source: row.source as AgentSkillSource,
    sourceZipPath: row.source_zip_path,
    storagePath: row.storage_path,
    updatedAt: row.updated_at,
    workspaceId: row.workspace_id,
    zipHash: row.zip_hash,
  }
}

export class SkillRepository {
  list(workspaceId?: string): AgentSkill[] {
    const db = getDatabase()
    const rows = workspaceId
      ? db.prepare('SELECT * FROM agent_skills WHERE workspace_id = ? ORDER BY updated_at DESC').all(workspaceId)
      : db.prepare('SELECT * FROM agent_skills ORDER BY updated_at DESC').all()
    return (rows as SkillRow[]).map(rowToSkill)
  }

  getById(id: string): AgentSkill | null {
    const db = getDatabase()
    const row = db.prepare('SELECT * FROM agent_skills WHERE id = ?').get(id) as SkillRow | undefined
    return row ? rowToSkill(row) : null
  }

  getByIdentifier(workspaceId: string, identifier: string): AgentSkill | null {
    const row = getDatabase()
      .prepare('SELECT * FROM agent_skills WHERE workspace_id = ? AND identifier = ? LIMIT 1')
      .get(workspaceId, identifier) as SkillRow | undefined
    return row ? rowToSkill(row) : null
  }

  getByNameOrIdentifier(name: string, workspaceId?: string): AgentSkill | null {
    const db = getDatabase()
    const normalized = name.trim()
    const row = workspaceId
      ? db.prepare(`
          SELECT * FROM agent_skills
          WHERE workspace_id = ? AND enabled = 1 AND (identifier = ? OR lower(name) = lower(?))
          ORDER BY updated_at DESC
          LIMIT 1
        `).get(workspaceId, normalized, normalized)
      : db.prepare(`
          SELECT * FROM agent_skills
          WHERE enabled = 1 AND (identifier = ? OR lower(name) = lower(?))
          ORDER BY updated_at DESC
          LIMIT 1
        `).get(normalized, normalized)
    return row ? rowToSkill(row as SkillRow) : null
  }

  insert(record: InsertAgentSkillRecord): AgentSkill {
    const db = getDatabase()
    const now = Date.now()
    db.prepare(`
      INSERT INTO agent_skills (
        id, workspace_id, identifier, name, description, source, storage_path,
        manifest_json, content_path, resources_json, source_zip_path, zip_hash,
        enabled, created_at, updated_at, accessed_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, NULL)
    `).run(
      record.id,
      record.workspaceId,
      record.identifier,
      record.name,
      record.description,
      record.source,
      record.storagePath,
      JSON.stringify(record.manifest),
      record.contentPath,
      JSON.stringify(record.resources),
      record.sourceZipPath ?? null,
      record.zipHash ?? null,
      now,
      now,
    )
    const created = this.getById(record.id)
    if (!created) throw new Error('Failed to create skill record.')
    return created
  }

  update(record: UpdateAgentSkillRecord): AgentSkill {
    const current = this.getById(record.id)
    if (!current) throw new Error('Skill not found.')
    const nextManifest = record.manifest ?? {
      ...current.manifest,
      description: record.description ?? current.description,
      name: record.name ?? current.name,
    }
    const now = Date.now()
    getDatabase().prepare(`
      UPDATE agent_skills
      SET name = ?, description = ?, manifest_json = ?, enabled = ?, updated_at = ?
      WHERE id = ?
    `).run(
      record.name ?? current.name,
      record.description ?? current.description,
      JSON.stringify(nextManifest),
      typeof record.enabled === 'boolean' ? (record.enabled ? 1 : 0) : (current.enabled ? 1 : 0),
      now,
      record.id,
    )
    const updated = this.getById(record.id)
    if (!updated) throw new Error('Failed to update skill record.')
    return updated
  }

  delete(id: string): AgentSkill | null {
    const current = this.getById(id)
    if (!current) return null
    getDatabase().prepare('DELETE FROM agent_skills WHERE id = ?').run(id)
    return current
  }

  markAccessed(id: string): void {
    getDatabase().prepare('UPDATE agent_skills SET accessed_at = ? WHERE id = ?').run(Date.now(), id)
  }
}
