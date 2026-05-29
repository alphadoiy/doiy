import { Type } from '@earendil-works/pi-ai'
import type { AgentTool, AgentToolResult } from '@earendil-works/pi-agent-core'
import { createSkill, getSkill, importSkillZip, listSkills, toggleSkill, updateSkill } from '../../skills'
import { downloadResource, resolveGithubSkillDownloadSource, resolveWorkspacePath } from '../../resources/ResourceService'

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

export function createSkillImportZipTool(roots: string[]): AgentTool {
  return {
    name: 'skill_import_zip',
    label: '导入 Skill Zip',
    description: 'Import one or more local zip files containing SKILL.md into the workspace skills folder.',
    parameters: Type.Object({
      paths: Type.Array(Type.String({ description: 'Local zip file path inside the workspace.' })),
    }),
    execute: async (_toolCallId, rawParams): Promise<AgentToolResult<any>> => {
      const params = rawParams as { paths?: string[] }
      const paths = Array.isArray(params.paths) ? params.paths.filter((item) => typeof item === 'string' && item.trim()) : []
      if (paths.length === 0) throw new Error('paths is required.')
      const resolvedPaths = paths.map((filePath) => resolveWorkspacePath(filePath, roots))
      const skills = await importSkillZip(resolvedPaths)
      return {
        content: [{ type: 'text', text: JSON.stringify({ skills: skills.map((skill) => ({ slug: skill.slug, name: skill.name, path: skill.path })) }) }],
        details: { skills },
      }
    },
  }
}

export function createSkillInstallFromUrlTool(): AgentTool {
  return {
    name: 'skill_install_from_url',
    label: '从 URL 安装 Skill',
    description: 'Install a skill from an HTTP/HTTPS URL. For GitHub repositories, read README first and follow documented installation links before falling back to zip import.',
    parameters: Type.Object({
      url: Type.String({ description: 'HTTP or HTTPS URL to a zip file.' }),
      filename: Type.Optional(Type.String({ description: 'Optional downloaded filename.' })),
    }),
    execute: async (_toolCallId, rawParams): Promise<AgentToolResult<any>> => {
      const params = rawParams as { url?: string; filename?: string }
      if (!params.url?.trim()) throw new Error('url is required.')
      const readmeSource = await resolveGithubSkillDownloadSource(params.url)
      const download = await downloadResource({
        url: readmeSource?.url ?? params.url,
        filename: params.filename ?? readmeSource?.filename,
        maxBytes: readmeSource ? 100_000_000 : undefined,
      })
      const skills = await importSkillZip([download.path])
      return {
        content: [{
          type: 'text',
          text: JSON.stringify({
            download,
            readmeSource,
            skills: skills.map((skill) => ({ slug: skill.slug, name: skill.name, path: skill.path })),
          }),
        }],
        details: { download, readmeSource, skills },
      }
    },
  }
}
