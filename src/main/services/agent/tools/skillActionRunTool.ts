import fs from 'node:fs'
import path from 'node:path'
import { Type } from '@earendil-works/pi-ai'
import type { AgentTool, AgentToolResult } from '@earendil-works/pi-agent-core'
import type { ArtifactRef, SkillRuntimeAction } from '@/shared/ipc'
import { findSkillByReference } from '../../skills'
import { isPathWithinRoots, toReadableFilePath } from './pathUtils'
import { createShellTool } from './shellTool'

const PATH_VALUE_FLAGS = new Set([
  '-i',
  '-o',
  '--config',
  '--data',
  '--dest',
  '--destination',
  '--file',
  '--input',
  '--out',
  '--out-dir',
  '--output',
  '--output-dir',
  '--path',
  '--payload',
  '--source',
  '--template',
  '--template-path',
])

type SkillActionRunInput = {
  skill?: string
  actionId?: string
  args?: string[]
}

type ShellResultDetails = Record<string, unknown> & {
  artifacts?: ArtifactRef[]
  errorSummary?: string
  failed?: boolean
  guidance?: string
  ok?: boolean
  processId?: string
  status?: string
  stderr?: string
  stdout?: string
  timedOut?: boolean
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value))
}

function shellQuote(value: string): string {
  if (value && /^[A-Za-z0-9_./:@%+=,-]+$/.test(value)) return value
  return `'${value.replace(/'/g, "'\"'\"'")}'`
}

function summarizeActions(actions: SkillRuntimeAction[]): Array<Pick<SkillRuntimeAction, 'id' | 'label' | 'runtime' | 'entrypoint' | 'argsHint' | 'outputs' | 'source'>> {
  return actions.map((action) => ({
    id: action.id,
    label: action.label,
    runtime: action.runtime,
    entrypoint: action.entrypoint,
    argsHint: action.argsHint,
    outputs: action.outputs,
    source: action.source,
  }))
}

function selectAction(actions: SkillRuntimeAction[], actionId?: string): SkillRuntimeAction {
  const requested = actionId?.trim()
  if (requested) {
    const action = actions.find((item) => item.id === requested || item.label === requested)
    if (action) return action
    throw new Error(JSON.stringify({
      error: 'Skill action not found.',
      requested,
      availableActions: summarizeActions(actions),
      guidance: 'Call skill_read to inspect available runtimeManifest.actions, then retry skill_action_run with an actionId from that list.',
    }))
  }

  if (actions.length === 1 && actions[0]) return actions[0]
  throw new Error(JSON.stringify({
    error: actions.length === 0 ? 'Skill has no runnable actions.' : 'actionId is required when a Skill has multiple actions.',
    availableActions: summarizeActions(actions),
    guidance: 'Call skill_read first if you need to choose an action.',
  }))
}

function resolveEntrypoint(skillDir: string, action: SkillRuntimeAction): string {
  const normalized = action.entrypoint.trim()
  if (!normalized) throw new Error(`Skill action ${action.id} has an empty entrypoint.`)
  if (path.isAbsolute(normalized)) {
    throw new Error(`Skill action ${action.id} entrypoint must be relative to the Skill directory.`)
  }

  const resolved = path.resolve(skillDir, normalized)
  if (!isPathWithinRoots(resolved, [skillDir])) {
    throw new Error(`Skill action ${action.id} entrypoint escapes the Skill directory.`)
  }
  if (!fs.existsSync(resolved)) {
    throw new Error(`Skill action entrypoint does not exist: ${normalized}`)
  }
  return toReadableFilePath(resolved, [skillDir])
}

function artifactSkillsRoot(workspaceRoot: string): string {
  return path.resolve(workspaceRoot, '.doiy', 'runtime', 'artifacts', 'skills')
}

function resolveExplicitPathToken(rawValue: string, workspaceRoot: string, skillDir: string): string | null {
  const value = rawValue.trim()
  if (!value) return null

  if (value.startsWith('artifact://skills/')) {
    const root = artifactSkillsRoot(workspaceRoot)
    const resolved = path.resolve(root, value.slice('artifact://skills/'.length))
    if (!isPathWithinRoots(resolved, [root])) {
      throw new Error(`artifact://skills path escapes the Skill artifact directory: ${rawValue}`)
    }
    return resolved
  }
  if (value.startsWith('workspace://')) {
    return path.resolve(workspaceRoot, value.slice('workspace://'.length))
  }
  if (value.startsWith('skill://')) {
    return path.resolve(skillDir, value.slice('skill://'.length))
  }
  if (/^\.doit(?:[/\\]|$)/.test(value)) {
    return path.resolve(workspaceRoot, value.replace(/^\.doit/, '.doiy'))
  }
  if (/^\.doiy(?:[/\\]|$)/.test(value)) {
    return path.resolve(workspaceRoot, value)
  }
  return null
}

function pathCandidateForToken(rawValue: string, workspaceRoot: string, skillDir: string): string | null {
  const value = rawValue.trim()
  if (!value || path.isAbsolute(value)) return value || null
  if (!/[./\\]/.test(value)) return null

  const skillRelative = path.resolve(skillDir, value)
  if (fs.existsSync(skillRelative)) return skillRelative

  const workspaceRelative = path.resolve(workspaceRoot, value)
  if (fs.existsSync(workspaceRelative)) return workspaceRelative

  return null
}

function resolveArgToken(rawValue: string, workspaceRoot: string, skillDir: string, approvedRoots: string[], forcePath: boolean): string {
  const explicit = resolveExplicitPathToken(rawValue, workspaceRoot, skillDir)
  if (explicit) {
    const resolved = path.resolve(explicit)
    if (!isPathWithinRoots(resolved, approvedRoots)) {
      throw new Error(`Resolved Skill action argument escapes approved roots: ${rawValue}`)
    }
    if (isPathWithinRoots(resolved, [artifactSkillsRoot(workspaceRoot)])) {
      fs.mkdirSync(path.dirname(resolved), { recursive: true })
    }
    return resolved
  }

  const candidate = pathCandidateForToken(rawValue, workspaceRoot, skillDir)
  if (!candidate) return rawValue

  const resolved = path.resolve(candidate)
  if (!isPathWithinRoots(resolved, approvedRoots)) return rawValue
  if (!forcePath && !fs.existsSync(resolved)) return rawValue
  return resolved
}

function normalizeArgs(args: string[] | undefined, workspaceRoot: string, skillDir: string, approvedRoots: string[]): string[] {
  const normalized: string[] = []
  let previousPathFlag = false

  for (const raw of args ?? []) {
    const value = String(raw)
    const equalsIndex = value.indexOf('=')
    if (equalsIndex > 0) {
      const flag = value.slice(0, equalsIndex)
      const flagValue = value.slice(equalsIndex + 1)
      if (PATH_VALUE_FLAGS.has(flag)) {
        normalized.push(`${flag}=${resolveArgToken(flagValue, workspaceRoot, skillDir, approvedRoots, true)}`)
        previousPathFlag = false
        continue
      }
    }

    if (previousPathFlag) {
      normalized.push(resolveArgToken(value, workspaceRoot, skillDir, approvedRoots, true))
      previousPathFlag = false
      continue
    }

    normalized.push(resolveArgToken(value, workspaceRoot, skillDir, approvedRoots, false))
    previousPathFlag = PATH_VALUE_FLAGS.has(value)
  }

  return normalized
}

function commandForAction(action: SkillRuntimeAction, entrypoint: string, args: string[]): string {
  switch (action.runtime) {
    case 'python':
      return ['python', entrypoint, ...args].map(shellQuote).join(' ')
    case 'node':
      return ['node', entrypoint, ...args].map(shellQuote).join(' ')
    case 'shell':
      return ['bash', entrypoint, ...args].map(shellQuote).join(' ')
    default:
      throw new Error(`Skill action ${action.id} has unsupported runtime: ${action.runtime}`)
  }
}

function patchArtifactSource(artifacts: unknown, toolCallId: string): ArtifactRef[] {
  return Array.isArray(artifacts)
    ? artifacts.filter(isRecord).map((artifact) => ({
        ...(artifact as ArtifactRef),
        sourceToolCallId: toolCallId,
        sourceToolName: 'skill_action_run',
      }))
    : []
}

export function createSkillActionRunTool(roots: string[]): AgentTool {
  return {
    name: 'skill_action_run',
    label: '运行 Skill 动作',
    description: 'Run a detected app-managed Skill runtime action by slug/name and actionId. The tool resolves the Skill directory, validates the action entrypoint, sets cwd to the Skill root, normalizes common workspace/artifact path arguments, and executes through the managed sandbox. Prefer this over hand-written shell commands for Skill runtimeManifest.actions.',
    parameters: Type.Object({
      skill: Type.String({ description: 'Skill slug or exact display name.' }),
      actionId: Type.Optional(Type.String({ description: 'runtimeManifest.actions[].id. Optional only when the Skill has exactly one action.' })),
      args: Type.Optional(Type.Array(Type.String(), { description: 'Command-line arguments for the action, excluding interpreter and entrypoint. Use artifact://skills/<file>, skill://<relative-file>, workspace://<relative-file>, or workspace-relative .doiy/... paths for file arguments.' })),
    }),
    executionMode: 'sequential',
    execute: async (toolCallId, rawParams, signal?): Promise<AgentToolResult<any>> => {
      const params = rawParams as SkillActionRunInput
      const workspaceRoot = roots[0] ? path.resolve(roots[0]) : process.cwd()
      const approvedRoots = roots.length > 0 ? roots.map((root) => path.resolve(root)) : [workspaceRoot]
      const skill = findSkillByReference(params.skill)
      const skillDir = path.resolve(skill.path)
      if (!isPathWithinRoots(skillDir, approvedRoots)) {
        throw new Error('Skill path is outside approved workspace roots.')
      }

      const actions = skill.runtimeManifest?.actions ?? []
      const action = selectAction(actions, params.actionId)
      const entrypoint = resolveEntrypoint(skillDir, action)
      const args = normalizeArgs(params.args, workspaceRoot, skillDir, approvedRoots)
      const command = commandForAction(action, entrypoint, args)
      const envProfile = 'sandbox'

      const shellTool = createShellTool(roots)
      const shellResult = await shellTool.execute(toolCallId, {
        action: 'run',
        command,
        cwd: skillDir,
        envProfile,
      }, signal)
      const shellDetails = isRecord(shellResult.details) ? shellResult.details as ShellResultDetails : {}
      const artifacts = patchArtifactSource(shellDetails.artifacts, toolCallId)
      const failed = shellDetails.failed === true || shellDetails.ok === false
      const result = {
        kind: 'skill_action_run',
        ok: shellDetails.ok,
        failed,
        timedOut: shellDetails.timedOut === true,
        processId: shellDetails.processId,
        status: shellDetails.status,
        command,
        cwd: skillDir,
        envProfile,
        skill: {
          slug: skill.slug,
          name: skill.name,
          path: skill.path,
        },
        action: {
          id: action.id,
          label: action.label,
          runtime: action.runtime,
          entrypoint: action.entrypoint,
          outputs: action.outputs,
          source: action.source,
        },
        args,
        stdout: shellDetails.stdout,
        stderr: shellDetails.stderr,
        errorSummary: shellDetails.errorSummary,
        guidance: shellDetails.guidance,
        artifacts,
        shell: {
          ...shellDetails,
          artifacts,
        },
      }
      return { content: [{ type: 'text', text: JSON.stringify(result) }], details: result }
    },
  }
}
