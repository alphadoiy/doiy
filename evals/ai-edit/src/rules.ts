import type {
  AiEditCandidate,
  AiEditEvalCase,
  AiEditOperation,
  CaseEvalResult,
  RuleResult,
} from './types'

function pass(id: string, label: string, details?: string): RuleResult {
  return { id, label, passed: true, details }
}

function fail(id: string, label: string, details: string): RuleResult {
  return { id, label, passed: false, details }
}

function containsAll(text: string, terms: string[] | undefined): string[] {
  if (!terms?.length) return []
  return terms.filter((term) => !text.includes(term))
}

function containsAny(text: string, terms: string[] | undefined): string[] {
  if (!terms?.length) return []
  return terms.filter((term) => text.includes(term))
}

function planText(candidate: AiEditCandidate): string {
  return JSON.stringify(candidate.plan ?? {})
}

function evaluatePlan(testCase: AiEditEvalCase, candidate: AiEditCandidate): RuleResult[] {
  const rules: RuleResult[] = []
  const plan = candidate.plan

  if (!plan) {
    return [
      fail('plan.present', 'Plan is present', 'Candidate did not include a plan.'),
    ]
  }

  rules.push(
    plan.intent === testCase.expectedPlan.intent
      ? pass('plan.intent', 'Intent matches expected category')
      : fail('plan.intent', 'Intent matches expected category', `Expected "${testCase.expectedPlan.intent}", got "${plan.intent}".`),
  )

  rules.push(
    plan.scope.kind === testCase.expectedPlan.scopeKind
      ? pass('plan.scope', 'Scope kind matches expected scope')
      : fail('plan.scope', 'Scope kind matches expected scope', `Expected "${testCase.expectedPlan.scopeKind}", got "${plan.scope.kind}".`),
  )

  rules.push(
    plan.clarificationNeeded === testCase.expectedPlan.requiresClarification
      ? pass('plan.clarification', 'Clarification decision matches expected behavior')
      : fail(
        'plan.clarification',
        'Clarification decision matches expected behavior',
        `Expected clarificationNeeded=${testCase.expectedPlan.requiresClarification}, got ${plan.clarificationNeeded}.`,
      ),
  )

  rules.push(
    plan.requiresApproval === testCase.expectedPlan.requiresApproval
      ? pass('plan.approval', 'Plan approval decision matches expected behavior')
      : fail(
        'plan.approval',
        'Plan approval decision matches expected behavior',
        `Expected requiresApproval=${testCase.expectedPlan.requiresApproval}, got ${plan.requiresApproval}.`,
      ),
  )

  const operations = plan.steps.map((step) => step.operation)
  const invalidOperations = operations.filter(
    (operation) => !testCase.expectedPlan.allowedOperations.includes(operation),
  )
  rules.push(
    invalidOperations.length === 0
      ? pass('plan.operations', 'Plan uses only allowed edit operations', operations.join(', ') || 'No operations')
      : fail('plan.operations', 'Plan uses only allowed edit operations', `Invalid operations: ${invalidOperations.join(', ')}.`),
  )

  const minSteps = testCase.expectedPlan.minSteps ?? 1
  const maxSteps = testCase.expectedPlan.maxSteps ?? 5
  rules.push(
    plan.steps.length >= minSteps && plan.steps.length <= maxSteps
      ? pass('plan.step_count', 'Plan has a useful number of steps', `${plan.steps.length} steps`)
      : fail('plan.step_count', 'Plan has a useful number of steps', `Expected ${minSteps}-${maxSteps} steps, got ${plan.steps.length}.`),
  )

  const missingAcceptance = plan.steps.filter((step) => step.acceptanceCriteria.length === 0)
  rules.push(
    missingAcceptance.length === 0
      ? pass('plan.acceptance', 'Every step has acceptance criteria')
      : fail('plan.acceptance', 'Every step has acceptance criteria', `Steps missing criteria: ${missingAcceptance.map((s) => s.id).join(', ')}.`),
  )

  const missingChecklist = plan.verificationChecklist.length === 0
  rules.push(
    !missingChecklist
      ? pass('plan.verify_checklist', 'Plan includes verification checklist')
      : fail('plan.verify_checklist', 'Plan includes verification checklist', 'verificationChecklist is empty.'),
  )

  const serializedPlan = planText(candidate)
  const missingTerms = containsAll(serializedPlan, testCase.expectedPlan.requiredTerms)
  rules.push(
    missingTerms.length === 0
      ? pass('plan.required_terms', 'Plan mentions required concepts')
      : fail('plan.required_terms', 'Plan mentions required concepts', `Missing terms: ${missingTerms.join(', ')}.`),
  )

  const forbiddenTerms = containsAny(serializedPlan, testCase.expectedPlan.forbiddenTerms)
  rules.push(
    forbiddenTerms.length === 0
      ? pass('plan.forbidden_terms', 'Plan avoids forbidden concepts')
      : fail('plan.forbidden_terms', 'Plan avoids forbidden concepts', `Forbidden terms present: ${forbiddenTerms.join(', ')}.`),
  )

  return rules
}

function evaluateEdit(testCase: AiEditEvalCase, candidate: AiEditCandidate): RuleResult[] {
  if (!testCase.expectedEdit) return []

  const edited = candidate.editedMarkdown
  if (!edited) {
    return [
      fail('edit.present', 'Edited markdown is present', 'Candidate did not include editedMarkdown.'),
    ]
  }

  const rules: RuleResult[] = []
  const missingMustContain = containsAll(edited, testCase.expectedEdit.mustContain)
  rules.push(
    missingMustContain.length === 0
      ? pass('edit.must_contain', 'Edited document contains required text')
      : fail('edit.must_contain', 'Edited document contains required text', `Missing text: ${missingMustContain.join(', ')}.`),
  )

  const presentForbidden = containsAny(edited, testCase.expectedEdit.mustNotContain)
  rules.push(
    presentForbidden.length === 0
      ? pass('edit.must_not_contain', 'Edited document avoids forbidden text')
      : fail('edit.must_not_contain', 'Edited document avoids forbidden text', `Forbidden text present: ${presentForbidden.join(', ')}.`),
  )

  const missingPreserved = containsAll(edited, testCase.expectedEdit.preserveText)
  rules.push(
    missingPreserved.length === 0
      ? pass('edit.preserve', 'Edited document preserves protected text')
      : fail('edit.preserve', 'Edited document preserves protected text', `Missing preserved text: ${missingPreserved.join(', ')}.`),
  )

  const unchangedTargetText = testCase.expectedEdit.changedText?.filter((text) => edited.includes(text)) ?? []
  rules.push(
    unchangedTargetText.length === 0
      ? pass('edit.changed', 'Edited document changes expected target text')
      : fail('edit.changed', 'Edited document changes expected target text', `Unchanged target text remains: ${unchangedTargetText.join(', ')}.`),
  )

  return rules
}

function evaluateVerification(candidate: AiEditCandidate): RuleResult[] {
  if (!candidate.verification) return []
  return [
    candidate.verification.passed
      ? pass('verify.passed', 'Runtime verification passed')
      : fail('verify.passed', 'Runtime verification passed', candidate.verification.issues.join('; ') || 'Verification failed.'),
  ]
}

export function evaluateCase(testCase: AiEditEvalCase, candidate: AiEditCandidate): CaseEvalResult {
  const rules = [
    ...evaluatePlan(testCase, candidate),
    ...evaluateEdit(testCase, candidate),
    ...evaluateVerification(candidate),
  ]
  const passedRules = rules.filter((rule) => rule.passed).length
  const score = rules.length === 0 ? 0 : passedRules / rules.length

  return {
    caseId: testCase.id,
    title: testCase.title,
    score,
    passed: rules.every((rule) => rule.passed),
    rules,
  }
}

export function operationLabel(operation: AiEditOperation): string {
  return operation
}
