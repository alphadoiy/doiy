import { patchMatchesPlanScope, unfinishedPlanStepsAreBlocking } from '../../../src/main/services/agent/tools/docEditPolicy'
import { applyDocPatch, locateAnchor, resolveUniqueSubstring } from '../../../src/main/services/agent/tools/docPatchEngine'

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

function testPatchRejectsAmbiguousAnchors(): void {
  const text = 'alpha repeated target\nmiddle\nalpha repeated target\n'
  const resolution = resolveUniqueSubstring(text, 'alpha repeated target')
  assert(!resolution.ok && resolution.error === 'ambiguous', 'Ambiguous patch anchors should be rejected before editing.')
  assert(locateAnchor(text, { type: 'text', value: 'alpha repeated target' }) === null, 'Ambiguous text anchors should not locate a target range.')
}

function testPatchRejectsMissingExpectedOldText(): void {
  const result = applyDocPatch(
    '## Intro\nold paragraph stays here\n',
    {
      operation: 'replace',
      anchor: { type: 'heading', value: 'Intro' },
      expectedOldText: 'different old paragraph',
      newText: 'new paragraph',
    },
  )
  assert(!result.ok && result.error.code === 'expected_old_text_mismatch', 'Patch should reject stale expectedOldText.')
}

function testPatchAppliesExpectedOldTextNearAnchor(): void {
  const result = applyDocPatch(
    '## Intro\nold paragraph stays here\n\n## Next\nold paragraph stays here\n',
    {
      operation: 'replace',
      anchor: { type: 'heading', value: 'Next' },
      expectedOldText: 'old paragraph stays here',
      newText: 'updated paragraph',
    },
  )
  assert(result.ok, 'Patch should apply expectedOldText when it is near the anchor.')
  if (result.ok) {
    assert(
      result.markdown === '## Intro\nold paragraph stays here\n\n## Next\nupdated paragraph\n',
      'Patch should only replace the occurrence near the resolved anchor.',
    )
  }
}

function testPatchPreservesAppendSpacing(): void {
  const result = applyDocPatch(
    '# Title\n',
    {
      operation: 'append',
      anchor: { type: 'end' },
      newText: 'Appended note',
    },
  )
  assert(result.ok, 'Append patch should succeed.')
  if (result.ok) {
    assert(result.markdown === '# Title\n\nAppended note', 'Append should preserve the existing paragraph separator behavior.')
  }
}

function testPatchRequiresRewriteApproval(): void {
  const result = applyDocPatch(
    'old doc',
    {
      operation: 'rewrite',
      anchor: { type: 'end' },
      newText: 'new doc',
    },
  )
  assert(!result.ok && result.error.code === 'rewrite_not_allowed', 'Rewrite should require an explicit rewrite allowance.')
}

function main(): void {
  testPatchCannotEscapePlanScope()
  testAppendScopeIsAppendOnly()
  testUnfinishedStepsAreWarnings()
  testPatchRejectsAmbiguousAnchors()
  testPatchRejectsMissingExpectedOldText()
  testPatchAppliesExpectedOldTextNearAnchor()
  testPatchPreservesAppendSpacing()
  testPatchRequiresRewriteApproval()
  console.log('AI edit tool guard checks passed')
}

main()
