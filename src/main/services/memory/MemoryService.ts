import { randomUUID } from 'node:crypto'
import type Database from 'better-sqlite3'
import { getDatabase } from '../database'
import { getLogger } from '../logging/LoggerService'

export type MemoryLayer = 'profile' | 'project' | 'session' | 'daily'
export type MemoryStatus = 'active' | 'archived' | 'pending'

export type MemoryItem = {
  id: string
  layer: MemoryLayer
  title: string
  body: string
  tags: string[]
  source: string
  sourceRunId?: string
  confidence: number
  status: MemoryStatus
  createdAt: number
  updatedAt: number
  accessedAt?: number
}

export type CreateMemoryInput = {
  layer?: MemoryLayer
  title: string
  body: string
  tags?: string[]
  source?: string
  sourceRunId?: string
  confidence?: number
  status?: MemoryStatus
}

export type MemorySearchResult = {
  item: MemoryItem
  score: number
}

type MemoryRow = {
  id: string
  layer: string
  title: string
  body: string
  tags_json: string
  source: string
  source_run_id: string | null
  confidence: number
  status: string
  created_at: number
  updated_at: number
  accessed_at: number | null
}

type MemorySearchRow = MemoryRow & {
  rank: number
}

const logger = getLogger('memory.service')

function normalizeLayer(value: unknown): MemoryLayer {
  return value === 'profile' || value === 'project' || value === 'session' || value === 'daily'
    ? value
    : 'project'
}

function normalizeStatus(value: unknown): MemoryStatus {
  return value === 'active' || value === 'archived' || value === 'pending'
    ? value
    : 'active'
}

function clampConfidence(value: unknown): number {
  const numberValue = typeof value === 'number' && Number.isFinite(value) ? value : 0.7
  return Math.max(0, Math.min(1, numberValue))
}

function normalizeTags(tags: unknown): string[] {
  if (!Array.isArray(tags)) return []
  return tags
    .map((tag) => String(tag).trim().toLowerCase())
    .filter(Boolean)
    .slice(0, 12)
}

function parseTags(value: string): string[] {
  try {
    return normalizeTags(JSON.parse(value))
  } catch {
    return []
  }
}

function toItem(row: MemoryRow): MemoryItem {
  return {
    id: row.id,
    layer: normalizeLayer(row.layer),
    title: row.title,
    body: row.body,
    tags: parseTags(row.tags_json),
    source: row.source,
    sourceRunId: row.source_run_id ?? undefined,
    confidence: clampConfidence(row.confidence),
    status: normalizeStatus(row.status),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    accessedAt: row.accessed_at ?? undefined,
  }
}

function buildFtsQuery(query: string): string {
  const terms = query
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]+/gu, ' ')
    .split(/\s+/)
    .map((term) => term.trim())
    .filter((term) => term.length >= 2)
    .slice(0, 10)

  if (terms.length === 0) return ''
  return terms.map((term) => `"${term.replace(/"/g, '""')}"`).join(' OR ')
}

function recencyBoost(updatedAt: number): number {
  const ageDays = Math.max(0, (Date.now() - updatedAt) / 86_400_000)
  return 1 / (1 + ageDays / 45)
}

export class MemoryService {
  private readonly db: Database.Database

  constructor(database = getDatabase()) {
    this.db = database
  }

  create(input: CreateMemoryInput): MemoryItem {
    const title = input.title.trim()
    const body = input.body.trim()
    if (!title) throw new Error('Memory title is required.')
    if (!body) throw new Error('Memory body is required.')

    const now = Date.now()
    const item: MemoryItem = {
      id: randomUUID(),
      layer: normalizeLayer(input.layer),
      title,
      body,
      tags: normalizeTags(input.tags),
      source: input.source?.trim() || 'agent',
      sourceRunId: input.sourceRunId?.trim() || undefined,
      confidence: clampConfidence(input.confidence),
      status: normalizeStatus(input.status),
      createdAt: now,
      updatedAt: now,
    }

    const insert = this.db.transaction((value: MemoryItem) => {
      this.db.prepare(`
        INSERT INTO memory_items (
          id, layer, title, body, tags_json, source, source_run_id, confidence, status,
          created_at, updated_at, accessed_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)
      `).run(
        value.id,
        value.layer,
        value.title,
        value.body,
        JSON.stringify(value.tags),
        value.source,
        value.sourceRunId ?? null,
        value.confidence,
        value.status,
        value.createdAt,
        value.updatedAt,
      )
      this.upsertFts(value)
    })

    insert(item)
    logger.info({ id: item.id, layer: item.layer, source: item.source }, 'memory created')
    return item
  }

  get(id: string): MemoryItem | null {
    const row = this.db.prepare(`
      SELECT * FROM memory_items WHERE id = ?
    `).get(id) as MemoryRow | undefined
    if (!row) return null
    this.db.prepare('UPDATE memory_items SET accessed_at = ? WHERE id = ?').run(Date.now(), id)
    return toItem({ ...row, accessed_at: Date.now() })
  }

  search(query: string, options?: { topK?: number; layers?: MemoryLayer[]; includePending?: boolean }): MemorySearchResult[] {
    const ftsQuery = buildFtsQuery(query)
    if (!ftsQuery) return []

    const topK = Math.max(1, Math.min(options?.topK ?? 5, 20))
    const includePending = options?.includePending === true
    const layers = options?.layers?.length ? options.layers : null

    const layerClause = layers ? `AND m.layer IN (${layers.map(() => '?').join(', ')})` : ''
    const statusClause = includePending ? "AND m.status IN ('active', 'pending')" : "AND m.status = 'active'"
    const params: unknown[] = [ftsQuery]
    if (layers) params.push(...layers)
    params.push(topK * 4)

    const rows = this.db.prepare(`
      SELECT m.*, bm25(memory_items_fts) AS rank
      FROM memory_items_fts
      JOIN memory_items m ON m.id = memory_items_fts.id
      WHERE memory_items_fts MATCH ?
        ${statusClause}
        ${layerClause}
      ORDER BY rank ASC
      LIMIT ?
    `).all(...params) as MemorySearchRow[]

    return rows
      .map((row) => {
        const item = toItem(row)
        const rankScore = 1 / (1 + Math.abs(row.rank))
        const score = rankScore * 0.65 + item.confidence * 0.2 + recencyBoost(item.updatedAt) * 0.15
        return { item, score }
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, topK)
  }

  private upsertFts(item: MemoryItem): void {
    this.db.prepare('DELETE FROM memory_items_fts WHERE id = ?').run(item.id)
    this.db.prepare(`
      INSERT INTO memory_items_fts (id, title, body, tags)
      VALUES (?, ?, ?, ?)
    `).run(item.id, item.title, item.body, item.tags.join(' '))
  }
}

let singleton: MemoryService | null = null

export function getMemoryService(): MemoryService {
  if (!singleton) singleton = new MemoryService()
  return singleton
}
