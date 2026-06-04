import type { DoiyToolManifest } from './tools/registry'

type ApprovalPolicyDecision =
  | { action: 'allow'; reason: string }
  | { action: 'ask'; cacheKey?: string }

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

export function evaluateToolApproval(
  manifest: DoiyToolManifest,
  args: unknown,
  approvedCache: ReadonlySet<string>,
): ApprovalPolicyDecision {
  if (manifest.humanIntervention === 'never') {
    return { action: 'allow', reason: 'Tool does not require approval.' }
  }

  if (manifest.name === 'shell') {
    const action = shellAction(args)
    if (action === 'observe') {
      return { action: 'allow', reason: 'Shell observe only reads an already approved process.' }
    }
    if (action === 'run') {
      const command = shellCommand(args)
      if (command && isReadOnlyShellCommand(command)) {
        return { action: 'allow', reason: 'Read-only shell inspection command.' }
      }
    }
  }

  const cacheKey = getToolApprovalCacheKey(manifest, args)
  if (cacheKey && approvedCache.has(cacheKey)) {
    return { action: 'allow', reason: 'Previously approved in this conversation turn.' }
  }

  return { action: 'ask', cacheKey }
}
