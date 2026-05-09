import type { AiEditScopeKind } from '@/shared/ipc'
import type { PatchOperation } from './docEditTypes'

export type PlanScopePolicy = {
  kind: AiEditScopeKind
  anchor?: string
}

function textMatchesScopeAnchor(text: string, scopeAnchor: string): boolean {
  const a = text.trim()
  const b = scopeAnchor.trim()
  if (!a || !b) return false
  return a.includes(b) || b.includes(a)
}

export function patchMatchesPlanScope(
  scope: PlanScopePolicy | null | undefined,
  operation: PatchOperation,
  candidateTexts: string[],
): boolean {
  if (!scope) return true
  if (scope.kind === 'append') return operation === 'append'
  if (scope.kind === 'document') return true
  if (operation === 'append' || operation === 'rewrite') return true
  if (!scope.anchor) return true
  return candidateTexts.some((text) => textMatchesScopeAnchor(text, scope.anchor!))
}

export function unfinishedPlanStepsAreBlocking(): boolean {
  return false
}
