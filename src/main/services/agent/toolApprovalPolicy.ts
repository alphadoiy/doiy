import type { DoiyToolManifest } from './tools/registry'

export type DoiySandboxMode = 'read-only' | 'workspace-write' | 'danger-full-access'
export type DoiyApprovalPolicy = 'untrusted' | 'on-request' | 'never'
export type DoiyApprovalsReviewer = 'user' | 'auto_review'

export type DoiyApprovalRuntimePolicy = {
  approvalPolicy: DoiyApprovalPolicy
  approvalsReviewer: DoiyApprovalsReviewer
  sandboxMode: DoiySandboxMode
}

type ApprovalPolicyDecision =
  | { action: 'allow'; policy: DoiyApprovalRuntimePolicy; reason: string }
  | { action: 'ask'; cacheKey?: string; policy: DoiyApprovalRuntimePolicy; reason: string }

export const DEFAULT_DOIY_APPROVAL_RUNTIME_POLICY: DoiyApprovalRuntimePolicy = {
  approvalPolicy: 'on-request',
  approvalsReviewer: 'user',
  sandboxMode: 'workspace-write',
}

const READ_ONLY_SHELL_COMMANDS = new Set([
  'cat',
  'du',
  'file',
  'find',
  'grep',
  'head',
  'ls',
  'pwd',
  'rg',
  'sed',
  'stat',
  'tail',
  'wc',
])

const READ_ONLY_GIT_SUBCOMMANDS = new Set([
  'branch',
  'diff',
  'grep',
  'log',
  'ls-files',
  'rev-parse',
  'show',
  'status',
])

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function shellAction(args: unknown): string {
  if (!isRecord(args)) return 'run'
  return typeof args.action === 'string' && args.action.trim() ? args.action.trim() : 'run'
}

function shellCommand(args: unknown): string | null {
  if (!isRecord(args) || typeof args.command !== 'string') return null
  const command = args.command.trim()
  return command || null
}

function normalizeShellCommand(command: string): string {
  return command.replace(/\s+/g, ' ').trim()
}

function splitShellSegments(command: string): string[] {
  return command
    .split(/\s*(?:&&|\|\||[;\n|])\s*/g)
    .map((segment) => segment.trim())
    .filter(Boolean)
}

function tokenizeShellSegment(segment: string): string[] {
  const tokens: string[] = []
  const pattern = /"([^"\\]*(?:\\.[^"\\]*)*)"|'([^'\\]*(?:\\.[^'\\]*)*)'|(\S+)/g
  let match: RegExpExecArray | null
  while ((match = pattern.exec(segment)) !== null) {
    tokens.push(match[1] ?? match[2] ?? match[3] ?? '')
  }
  return tokens.filter(Boolean)
}

function commandName(token: string): string {
  return token.split('/').pop()?.trim() ?? token.trim()
}

function hasShellWriteOperator(command: string): boolean {
  return /(^|[^<])>{1,2}|\d>{1,2}|<|`|\$\(/.test(command)
}

function hasShellControlOperator(command: string): boolean {
  return /&&|\|\||[;\n|]/.test(command) || hasShellWriteOperator(command)
}

function isReadOnlyShellSegment(segment: string): boolean {
  const tokens = tokenizeShellSegment(segment)
  if (tokens.length === 0) return false

  const name = commandName(tokens[0])
  if (name === 'git') {
    const subcommand = tokens.find((token, index) => index > 0 && !token.startsWith('-'))
    if (!subcommand || !READ_ONLY_GIT_SUBCOMMANDS.has(subcommand)) return false
    if (subcommand === 'branch') {
      return !tokens.some((token) => ['-d', '-D', '-m', '-M', '-c', '-C', '--delete', '--move', '--copy'].includes(token))
    }
    if (subcommand === 'diff') {
      return !tokens.some((token) => token === '--output' || token.startsWith('--output='))
    }
    return true
  }

  if (!READ_ONLY_SHELL_COMMANDS.has(name)) return false
  if (name === 'sed' && tokens.some((token) => token === '-i' || token.startsWith('-i'))) return false
  if (name === 'find' && tokens.some((token) => ['-delete', '-exec', '-execdir', '-ok', '-okdir'].includes(token))) return false
  return true
}

function isReadOnlyShellCommand(command: string): boolean {
  if (hasShellWriteOperator(command)) return false
  const segments = splitShellSegments(command)
  return segments.length > 0 && segments.every(isReadOnlyShellSegment)
}

export function getToolApprovalCacheKey(manifest: DoiyToolManifest, args: unknown): string | undefined {
  if (manifest.humanIntervention === 'never') return undefined

  if (manifest.name === 'shell') {
    const action = shellAction(args)
    if (action === 'run') {
      const command = shellCommand(args)
      return command ? `shell:run:${normalizeShellCommand(command)}` : undefined
    }
    if (action === 'observe') return 'shell:observe'
    return undefined
  }

  if (manifest.humanIntervention === 'required') return `tool:${manifest.name}`
  return undefined
}

export function getToolApprovalSessionCacheKey(manifest: DoiyToolManifest, args: unknown): string | undefined {
  if (manifest.humanIntervention === 'never') return undefined

  if (manifest.name === 'shell') {
    const action = shellAction(args)
    if (action === 'run') {
      const command = shellCommand(args)
      return command ? `shell:run-prefix:${normalizeShellCommand(command)}` : undefined
    }
    if (action === 'observe') return 'shell:observe'
    return undefined
  }

  if (manifest.humanIntervention === 'required') return `tool:${manifest.name}`
  return undefined
}

function isApprovedByCache(manifest: DoiyToolManifest, args: unknown, approvedCache: ReadonlySet<string>): boolean {
  const cacheKey = getToolApprovalCacheKey(manifest, args)
  if (cacheKey && approvedCache.has(cacheKey)) return true

  if (manifest.name !== 'shell') return false
  if (shellAction(args) !== 'run') return false

  const command = shellCommand(args)
  if (!command) return false

  const normalizedCommand = normalizeShellCommand(command)
  for (const key of approvedCache) {
    const prefix = key.startsWith('shell:run-prefix:') ? key.slice('shell:run-prefix:'.length) : ''
    if (!prefix) continue
    if (normalizedCommand === prefix) return true
    if (!normalizedCommand.startsWith(`${prefix} `)) continue

    const remainder = normalizedCommand.slice(prefix.length).trim()
    if (remainder && !hasShellControlOperator(remainder)) return true
  }

  return false
}

export function evaluateToolApproval(
  manifest: DoiyToolManifest,
  args: unknown,
  approvedCache: ReadonlySet<string>,
  policy: DoiyApprovalRuntimePolicy = DEFAULT_DOIY_APPROVAL_RUNTIME_POLICY,
): ApprovalPolicyDecision {
  if (policy.approvalPolicy === 'never') {
    return { action: 'allow', policy, reason: '当前审批策略为 never，工具调用不暂停审批。' }
  }

  if (manifest.humanIntervention === 'never') {
    return { action: 'allow', policy, reason: '工具调用保持在已授权的低风险边界内。' }
  }

  if (manifest.name === 'shell') {
    const action = shellAction(args)
    if (action === 'observe') {
      return { action: 'allow', policy, reason: 'Shell observe 仅读取已批准进程的状态。' }
    }
    if (action === 'run') {
      const command = shellCommand(args)
      if (command && isReadOnlyShellCommand(command)) {
        return { action: 'allow', policy, reason: '这是工作区边界内的常规只读巡检命令。' }
      }
    }
  }

  if (isApprovedByCache(manifest, args, approvedCache)) {
    return { action: 'allow', policy, reason: '本轮对话中已批准过同类工具调用。' }
  }

  const cacheKey = getToolApprovalCacheKey(manifest, args)

  if (manifest.name === 'shell') {
    return {
      action: 'ask',
      cacheKey,
      policy,
      reason: '该命令不是常规只读巡检命令，按 on-request 策略需要先审批再执行。',
    }
  }

  if (manifest.humanIntervention === 'always') {
    return {
      action: 'ask',
      cacheKey,
      policy,
      reason: '该工具被标记为高风险工具，每次执行前都需要审批。',
    }
  }

  return {
    action: 'ask',
    cacheKey,
    policy,
    reason: '该工具可能写入数据或产生副作用，按 workspace-write/on-request 边界需要审批。',
  }
}
