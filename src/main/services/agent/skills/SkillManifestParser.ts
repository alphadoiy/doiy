import path from 'node:path'
import type { AgentSkillManifest } from './types'

const FRONTMATTER_RE = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/

function slugify(input: string): string {
  return input
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
}

function parseScalar(value: string): unknown {
  const trimmed = value.trim()
  if (trimmed === 'true') return true
  if (trimmed === 'false') return false
  if (/^\d+$/.test(trimmed)) return Number(trimmed)
  return trimmed.replace(/^["']|["']$/g, '')
}

function parseFrontmatter(markdown: string): Partial<AgentSkillManifest> {
  const match = markdown.match(FRONTMATTER_RE)
  if (!match) return {}

  const out: Record<string, unknown> = {}
  for (const line of match[1].split(/\r?\n/g)) {
    const idx = line.indexOf(':')
    if (idx <= 0) continue
    const key = line.slice(0, idx).trim()
    const value = line.slice(idx + 1).trim()
    if (!key) continue
    out[key] = parseScalar(value)
  }
  return out
}

function extractTitle(markdown: string, fallback: string): string {
  const heading = markdown.match(/^#\s+(.+)$/m)?.[1]?.trim()
  if (heading) return heading
  return fallback
}

function extractDescription(markdown: string): string {
  const withoutFrontmatter = markdown.replace(FRONTMATTER_RE, '').trim()
  const lines = withoutFrontmatter
    .split(/\r?\n/g)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#'))
  return lines[0]?.slice(0, 240) || 'Reusable Doiy agent skill.'
}

export function normalizeSkillIdentifier(input: string): string {
  const normalized = slugify(input)
  if (!normalized) throw new Error('Skill identifier must contain at least one letter or number.')
  return normalized
}

export function parseSkillManifest(input: {
  manifestJson?: string
  skillMarkdown: string
  fallbackName: string
}): AgentSkillManifest {
  let explicit: Partial<AgentSkillManifest> = {}
  if (input.manifestJson?.trim()) {
    try {
      const parsed = JSON.parse(input.manifestJson) as Partial<AgentSkillManifest>
      if (parsed && typeof parsed === 'object') explicit = parsed
    } catch (error) {
      const wrapped = new Error(`Invalid skill.json: ${error instanceof Error ? error.message : String(error)}`) as Error & {
        cause?: unknown
      }
      wrapped.cause = error
      throw wrapped
    }
  }

  const frontmatter = parseFrontmatter(input.skillMarkdown)
  const fallbackTitle = path.basename(input.fallbackName, path.extname(input.fallbackName)) || 'Untitled Skill'
  const name = String(explicit.name ?? frontmatter.name ?? extractTitle(input.skillMarkdown, fallbackTitle)).trim()
  const description = String(
    explicit.description ?? frontmatter.description ?? extractDescription(input.skillMarkdown),
  ).trim()
  const identifier = normalizeSkillIdentifier(
    String(explicit.identifier ?? frontmatter.identifier ?? name),
  )

  if (!name) throw new Error('Skill name is required.')
  if (!description) throw new Error('Skill description is required.')

  return {
    ...frontmatter,
    ...explicit,
    description,
    identifier,
    name,
  }
}
