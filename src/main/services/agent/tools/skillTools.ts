import { Type } from '@earendil-works/pi-ai'
import type { AgentTool, AgentToolResult } from '@earendil-works/pi-agent-core'
import { createSkill, getSkill, listSkills, toggleSkill, updateSkill } from '../../skills'

export function createSkillListTool(): AgentTool {
  return {
    name: 'skill_list',
    label: '列出 Skills',
    description: 'List local workspace skills, including slug, name, description and enabled status.',
    parameters: Type.Object({}),
    execute: async (): Promise<AgentToolResult<any>> => {
      const skills = listSkills()
      return { content: [{ type: 'text', text: JSON.stringify({ skills }) }], details: { skills } }
    },
  }
}

export function createSkillReadTool(): AgentTool {
  return {
    name: 'skill_read',
    label: '读取 Skill',
    description: 'Read a local workspace skill by slug. Returns SKILL.md and file list.',
    parameters: Type.Object({
      slug: Type.String({ description: 'Skill slug.' }),
    }),
    execute: async (_toolCallId, rawParams): Promise<AgentToolResult<any>> => {
      const params = rawParams as { slug?: string }
      const slug = params.slug?.trim()
      if (!slug) throw new Error('slug is required.')
      const skill = getSkill(slug)
      if (!skill) throw new Error(`Skill not found: ${slug}`)
      return { content: [{ type: 'text', text: skill.skillMd }], details: skill }
    },
  }
}

export function createSkillCreateTool(): AgentTool {
  return {
    name: 'skill_create',
    label: '创建 Skill',
    description: 'Create a new workspace skill folder with SKILL.md. Use when the user asks to create a reusable skill.',
    parameters: Type.Object({
      name: Type.String({ description: 'Skill display name.' }),
      description: Type.String({ description: 'When this skill should be used.' }),
      content: Type.Optional(Type.String({ description: 'Full SKILL.md content, or body content to wrap with frontmatter.' })),
      enabled: Type.Optional(Type.Boolean({ description: 'Whether the skill should be enabled. Defaults to true.' })),
    }),
    execute: async (_toolCallId, rawParams): Promise<AgentToolResult<any>> => {
      const params = rawParams as { name?: string; description?: string; content?: string; enabled?: boolean }
      if (!params.name?.trim()) throw new Error('name is required.')
      const skill = createSkill({
        name: params.name,
        description: params.description,
        content: params.content,
        enabled: params.enabled,
      })
      return { content: [{ type: 'text', text: JSON.stringify({ slug: skill.slug, path: skill.path }) }], details: skill }
    },
  }
}

export function createSkillUpdateTool(): AgentTool {
  return {
    name: 'skill_update',
    label: '更新 Skill',
    description: 'Update an existing workspace skill SKILL.md or metadata.',
    parameters: Type.Object({
      slug: Type.String({ description: 'Skill slug.' }),
      name: Type.Optional(Type.String({ description: 'New display name.' })),
      description: Type.Optional(Type.String({ description: 'New trigger description.' })),
      skillMd: Type.Optional(Type.String({ description: 'Full replacement SKILL.md markdown.' })),
      enabled: Type.Optional(Type.Boolean({ description: 'Enabled state.' })),
    }),
    execute: async (_toolCallId, rawParams): Promise<AgentToolResult<any>> => {
      const params = rawParams as { slug?: string; name?: string; description?: string; skillMd?: string; enabled?: boolean }
      if (!params.slug?.trim()) throw new Error('slug is required.')
      const skill = updateSkill({
        slug: params.slug,
        name: params.name,
        description: params.description,
        skillMd: params.skillMd,
        enabled: params.enabled,
      })
      return { content: [{ type: 'text', text: JSON.stringify({ slug: skill.slug, updatedAt: skill.updatedAt }) }], details: skill }
    },
  }
}

export function createSkillToggleTool(): AgentTool {
  return {
    name: 'skill_toggle',
    label: '开关 Skill',
    description: 'Enable or disable a workspace skill.',
    parameters: Type.Object({
      slug: Type.String({ description: 'Skill slug.' }),
      enabled: Type.Boolean({ description: 'Target enabled state.' }),
    }),
    execute: async (_toolCallId, rawParams): Promise<AgentToolResult<any>> => {
      const params = rawParams as { slug?: string; enabled?: boolean }
      if (!params.slug?.trim()) throw new Error('slug is required.')
      if (typeof params.enabled !== 'boolean') throw new Error('enabled is required.')
      const skill = toggleSkill(params.slug, params.enabled)
      return { content: [{ type: 'text', text: JSON.stringify({ slug: skill.slug, enabled: skill.enabled }) }], details: skill }
    },
  }
}
