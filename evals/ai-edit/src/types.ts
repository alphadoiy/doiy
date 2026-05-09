export type AiEditIntent =
  | 'polish'
  | 'summarize'
  | 'continue'
  | 'expand'
  | 'shorten'
  | 'translate'
  | 'restructure'
  | 'custom'

export type AiEditScopeKind = 'selection' | 'paragraph' | 'section' | 'document' | 'append'

export type AiEditOperation =
  | 'replace'
  | 'insert_after'
  | 'insert_before'
  | 'append'
  | 'rewrite'

export interface AiEditPlanStep {
  id: string
  title: string
  target: string
  operation: AiEditOperation
  expectedChange: string
  acceptanceCriteria: string[]
}

export interface AiEditPlan {
  intent: AiEditIntent
  scope: {
    kind: AiEditScopeKind
    anchor?: string
    reason: string
  }
  userGoal: string
  assumptions: string[]
  requiresApproval: boolean
  approvalReason?: string
  clarificationNeeded: boolean
  clarificationQuestion?: string
  steps: AiEditPlanStep[]
  risks: string[]
  verificationChecklist: string[]
}

export interface AiEditEvalCase {
  id: string
  title: string
  category: AiEditIntent
  command: string
  document: string
  selection?: {
    text: string
  }
  expectedPlan: {
    intent: AiEditIntent
    scopeKind: AiEditScopeKind
    allowedOperations: AiEditOperation[]
    requiresApproval: boolean
    requiresClarification: boolean
    requiredTerms?: string[]
    forbiddenTerms?: string[]
    minSteps?: number
    maxSteps?: number
  }
  expectedEdit?: {
    mustContain?: string[]
    mustNotContain?: string[]
    preserveText?: string[]
    changedText?: string[]
  }
}

export interface AiEditCandidate {
  caseId: string
  plan?: AiEditPlan
  editedMarkdown?: string
  verification?: {
    passed: boolean
    issues: string[]
    warnings?: string[]
    diff?: {
      addedLines: number
      removedLines: number
      changed: boolean
      beforeLineCount: number
      afterLineCount: number
    }
    checklist?: string[]
    notes?: string
  }
}

export interface RuleResult {
  id: string
  label: string
  passed: boolean
  details?: string
}

export interface CaseEvalResult {
  caseId: string
  title: string
  score: number
  passed: boolean
  rules: RuleResult[]
}

export interface EvalSummary {
  total: number
  passed: number
  failed: number
  averageScore: number
  results: CaseEvalResult[]
}
