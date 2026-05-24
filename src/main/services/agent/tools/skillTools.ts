import { Type } from '@mariozechner/pi-ai'
import type { AgentTool, AgentToolResult } from '@mariozechner/pi-agent-core'
import { activateSkill, createSkill, importSkillFromZipPath, readResource, searchSkills } from '../skills'

function jsonResult(payload: Record<string, unknown>): AgentToolResult<unknown> {
  return {
    content: [{ type: 'text', text: JSON.stringify(payload) }],
    details: payload,
  }
}

function resourceTree(resources: Array<{ path: string; size: number; fileType: string }>): string {
  if (resources.length === 0) return ''
  const lines = resources.map((resource) => `- ${resource.path} (${resource.size} bytes)`)
  return ['\n\n附加参考文件可通过 skill_read_resource 读取：', ...lines].join('\n')
}

export function createSkillActivateTool(): AgentTool {
  return {
    description:
      'Activate a Doiy skill by exact name or identifier. Returns reusable instructions that must be followed for the current task.',
    execute: async (_toolCallId, rawParams): Promise<AgentToolResult<unknown>> => {
      const params = rawParams as { name: string }
      const result = activateSkill(params.name)
      const text = [
        `# Skill: ${result.skill.name}`,
        '',
        result.skill.content,
        resourceTree(result.skill.resources),
      ].join('\n')
      return {
        content: [{ type: 'text', text }],
        details: {
          description: result.skill.description,
          hasResources: result.hasResources,
          id: result.skill.id,
          identifier: result.skill.identifier,
          name: result.skill.name,
          resources: result.skill.resources,
        },
      }
    },
    label: 'Activate Skill',
    name: 'skill_activate',
    parameters: Type.Object({
      name: Type.String({ description: 'The exact skill name or identifier from available_skills.' }),
    }),
  }
}

export function createSkillSearchTool(): AgentTool {
  return {
    description:
      'Search enabled Doiy skills by task, name, or identifier. Returns compact metadata only; call skill_activate for the full SKILL.md before following a skill.',
    execute: async (_toolCallId, rawParams): Promise<AgentToolResult<unknown>> => {
      const params = rawParams as { query: string; limit?: number; workspaceId?: string }
      const results = searchSkills({
        limit: params.limit,
        query: params.query,
        workspaceId: params.workspaceId,
      })
      return jsonResult({
        count: results.length,
        results: results.map((skill) => ({
          description: skill.description,
          hasResources: skill.resources.length > 0,
          id: skill.id,
          identifier: skill.identifier,
          name: skill.name,
          resources: skill.resources,
          score: skill.score,
          source: skill.source,
        })),
      })
    },
    label: 'Search Skills',
    name: 'skill_search',
    parameters: Type.Object({
      query: Type.String({ description: 'Task description, skill name, or identifier to search for.' }),
      limit: Type.Optional(Type.Number({ description: 'Maximum number of skills to return. Defaults to 12 and is capped.' })),
      workspaceId: Type.Optional(Type.String({ description: 'Optional Doiy skill workspace id.' })),
    }),
  }
}

export function createSkillReadResourceTool(): AgentTool {
  return {
    description:
      'Read a reference file attached to an activated Doiy skill. Only files under references/ are readable.',
    execute: async (_toolCallId, rawParams): Promise<AgentToolResult<unknown>> => {
      const params = rawParams as { idOrIdentifier: string; path: string }
      const content = readResource({
        idOrIdentifier: params.idOrIdentifier,
        path: params.path,
      })
      const result = {
        content,
        path: params.path,
        skill: params.idOrIdentifier,
      }
      return { content: [{ type: 'text', text: JSON.stringify(result) }], details: result }
    },
    label: 'Read Skill Resource',
    name: 'skill_read_resource',
    parameters: Type.Object({
      idOrIdentifier: Type.String({ description: 'Skill id, name, or identifier.' }),
      path: Type.String({ description: 'Reference file path under references/.' }),
    }),
  }
}

export function createSkillCreateTool(): AgentTool {
  return {
    description:
      'Install a new Doiy skill from generated SKILL.md content. Use this when the user asks to create, add, install, or save a skill inside Doiy. Do not use note_write for skill installation.',
    execute: async (_toolCallId, rawParams): Promise<AgentToolResult<unknown>> => {
      const params = rawParams as {
        name: string
        description: string
        content: string
        identifier?: string
        workspaceId?: string
      }
      const skill = createSkill({
        content: params.content,
        description: params.description,
        identifier: params.identifier,
        name: params.name,
        workspaceId: params.workspaceId,
      })
      return jsonResult({
        action: 'created',
        description: skill.description,
        id: skill.id,
        identifier: skill.identifier,
        name: skill.name,
        source: skill.source,
      })
    },
    label: 'Install Skill',
    name: 'skill_create',
    parameters: Type.Object({
      name: Type.String({ description: 'Human-readable skill name.' }),
      description: Type.String({ description: 'Short description of what the skill does.' }),
      content: Type.String({ description: 'Complete SKILL.md content to install.' }),
      identifier: Type.Optional(Type.String({ description: 'Optional stable skill identifier.' })),
      workspaceId: Type.Optional(Type.String({ description: 'Optional Doiy skill workspace id.' })),
    }),
  }
}

export function createSkillImportZipTool(): AgentTool {
  return {
    description:
      'Install a Doiy skill from a local ZIP file path. The ZIP must contain SKILL.md and may contain references/. Use this when the user provides an existing skill ZIP path.',
    execute: async (_toolCallId, rawParams): Promise<AgentToolResult<unknown>> => {
      const params = rawParams as { zipPath: string; workspaceId?: string }
      const result = importSkillFromZipPath({
        workspaceId: params.workspaceId,
        zipPath: params.zipPath,
      })
      return jsonResult({
        action: 'imported',
        description: result.skill.description,
        id: result.skill.id,
        identifier: result.skill.identifier,
        name: result.skill.name,
        source: result.skill.source,
        status: result.status,
      })
    },
    label: 'Import Skill ZIP',
    name: 'skill_import_zip',
    parameters: Type.Object({
      zipPath: Type.String({ description: 'Absolute local path to a skill ZIP file.' }),
      workspaceId: Type.Optional(Type.String({ description: 'Optional Doiy skill workspace id.' })),
    }),
  }
}
