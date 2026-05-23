type WriteApprovalKind = 'knowledge_create' | 'note_write'
const WRITE_APPROVAL_TTL_MS = 10 * 60 * 1000

type WriteApproval = {
  createdAt: number
  kind: WriteApprovalKind
  constraints: Record<string, unknown>
  token: string
}

const approvals = new Map<string, WriteApproval>()

function isExpired(approval: WriteApproval, now = Date.now()): boolean {
  return now - approval.createdAt > WRITE_APPROVAL_TTL_MS
}

function pruneExpiredApprovals(now = Date.now()): void {
  for (const [token, approval] of approvals) {
    if (isExpired(approval, now)) approvals.delete(token)
  }
}

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalize)
  if (!value || typeof value !== 'object') return value
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>)
      .filter(([, item]) => item !== undefined)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, item]) => [key, canonicalize(item)]),
  )
}

function matchesApprovedParams(expected: Record<string, unknown>, actual: Record<string, unknown>): boolean {
  return JSON.stringify(canonicalize(expected)) === JSON.stringify(canonicalize(actual))
}

export function createWriteApproval(kind: WriteApprovalKind, constraints: Record<string, unknown>): string {
  pruneExpiredApprovals()
  const token = `${kind}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
  approvals.set(token, {
    createdAt: Date.now(),
    kind,
    constraints,
    token,
  })
  return token
}

export function consumeWriteApproval(kind: WriteApprovalKind, token: string | undefined, constraints: Record<string, unknown>): void {
  if (!token) {
    throw new Error(`${kind} requires an approvalToken from the matching prepare tool.`)
  }
  const approval = approvals.get(token)
  if (!approval || approval.kind !== kind || isExpired(approval)) {
    if (approval && isExpired(approval)) approvals.delete(token)
    throw new Error(`Invalid or expired approvalToken for ${kind}.`)
  }
  if (!matchesApprovedParams(approval.constraints, constraints)) {
    throw new Error(`Write parameters do not match the approved ${kind} prepare request.`)
  }
  approvals.delete(token)
}
