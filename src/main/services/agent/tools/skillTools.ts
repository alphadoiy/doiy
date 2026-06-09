import { Type } from '@earendil-works/pi-ai'
import type { AgentTool, AgentToolResult } from '@earendil-works/pi-agent-core'
import type { SkillDetail } from '@/shared/ipc'
import { buildSkillInvocationPrompt, createSkill, findSkillByReference, getSkill, importSkillZip, listSkills, toggleSkill, updateSkill } from '../../skills'
import { downloadResource, resolveGithubSkillDownloadSource, resolveWorkspacePath } from '../../resources/ResourceService'

function summarizeSkill(skill: SkillDetail): Record<string, unknown> {
  const runtimeActions = skill.runtimeManifest?.actions?.map((action) => ({
    id: action.id,
    label: action.label,
    runtime: action.runtime,
    entrypoint: action.entrypoint,
    argsHint: action.argsHint,
    outputs: action.outputs,
    source: action.source,
  })) ?? []
  return {
    slug: skill.slug,
    name: skill.name,
    description: skill.description,
    enabled: skill.enabled,
    path: skill.path,
    skillMd: skill.skillMd,
    runtimeManifest: skill.runtimeManifest
      ? {
          status: skill.runtimeManifest.status,
          runtimes: skill.runtimeManifest.runtimes,
          skillFingerprint: skill.runtimeManifest.skillFingerprint,
          python: skill.runtimeManifest.python,
          node: skill.runtimeManifest.node,
          permissions: skill.runtimeManifest.permissions,
          outputs: skill.runtimeManifest.outputs,
          diagnostics: skill.runtimeManifest.diagnostics,
          actions: runtimeActions,
        }
      : null,
    files: skill.files.slice(0, 200),
    fileCount: skill.files.length,
    truncatedFiles: skill.files.length > 200,
    guidance: 'Use skill_use to load SKILL.md as task instructions when this skill matches the user request. Use normal read/glob tools for support files. When runtimeManifest.actions contains a suitable action, prefer skill_action_run over hand-written shell commands; otherwise use shell envProfile="sandbox" for Skill scripts that need isolated execution or dependency installation.',
  }
}

function getRequiredSkill(slugInput?: string): SkillDetail {
  const slug = slugInput?.trim()
  if (!slug) throw new Error('slug is required.')
  const skill = getSkill(slug)
  if (!skill) throw new Error(`Skill not found: ${slug}`)
  return skill
}

export function createSkillUseTool(): AgentTool {
  return {
    name: 'skill_use',
    label: '使用 Skill',
    description: 'Invoke an installed workspace skill by slug or exact name. Loads its SKILL.md as task instructions so the next model turn can follow it before using read/glob/rg/shell. Use this before answering or running shell when the user selected, mentioned, or clearly matched a skill.',
    parameters: Type.Object({
      skill: Type.String({ description: 'Skill slug or exact display name.' }),
      args: Type.Optional(Type.String({ description: 'Optional user arguments or task-specific instruction to pass into the skill.' })),
    }),
    executionMode: 'sequential',
    execute: async (_toolCallId, rawParams): Promise<AgentToolResult<any>> => {
      const params = rawParams as { skill?: string; args?: string }
      const skill = findSkillByReference(params.skill)
      const text = buildSkillInvocationPrompt(skill, params.args)
      return {
        content: [{ type: 'text', text }],
        details: {
          slug: skill.slug,
          name: skill.name,
          path: skill.path,
          runtimeManifest: skill.runtimeManifest,
          guidance: 'Continue the task using the loaded Skill instructions. Use read/glob/rg for support files. If runtimeManifest.actions exposes a suitable script, prefer skill_action_run; use shell only for commands that are not represented as Skill actions.',
        },
      }
    },
  }
}

export function createSkillListTool(): AgentTool {
  return {
    name: 'skill_list',
    label: '列出 Skills',
    description: 'List app-managed workspace skills, including slug, name, description and enabled status. Use this before referencing an installed skill by name or slug.',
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
    description: 'Read an app-managed workspace skill by slug. Returns SKILL.md, detected runtime metadata and file list.',
    parameters: Type.Object({
      slug: Type.String({ description: 'Skill slug.' }),
    }),
    execute: async (_toolCallId, rawParams): Promise<AgentToolResult<any>> => {
      const params = rawParams as { slug?: string }
      const skill = getRequiredSkill(params.slug)
      const result = summarizeSkill(skill)
      return { content: [{ type: 'text', text: JSON.stringify(result) }], details: skill }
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
