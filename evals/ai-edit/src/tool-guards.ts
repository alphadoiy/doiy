import { patchMatchesPlanScope, unfinishedPlanStepsAreBlocking } from '../../../src/main/services/agent/tools/docEditPolicy'

function assert(condition: unknown, message: string): void {
  if (!condition) throw new Error(message)
}

function testPatchCannotEscapePlanScope(): void {
  const scope = {
    kind: 'selection' as const,
    anchor: '需要润色的 A 段内容',
  }

  assert(
    patchMatchesPlanScope(scope, 'replace', ['需要润色的 A 段内容']),
    'Patch should be allowed when target text matches the approved scope anchor.',
  )
  assert(
    !patchMatchesPlanScope(scope, 'replace', ['不应改动的 B 段内容']),
    'Patch should be rejected when target text does not match the approved scope anchor.',
  )
}

function testAppendScopeIsAppendOnly(): void {
  const scope = { kind: 'append' as const }
  assert(patchMatchesPlanScope(scope, 'append', []), 'Append scope should allow append operations.')
  assert(!patchMatchesPlanScope(scope, 'replace', ['anything']), 'Append scope should reject replace operations.')
}

function testUnfinishedStepsAreWarnings(): void {
  assert(!unfinishedPlanStepsAreBlocking(), 'Unfinished bookkeeping steps should be warnings, not blocking failures.')
}

function main(): void {
  testPatchCannotEscapePlanScope()
  testAppendScopeIsAppendOnly()
  testUnfinishedStepsAreWarnings()
  console.log('AI edit tool guard checks passed')
}

main()
