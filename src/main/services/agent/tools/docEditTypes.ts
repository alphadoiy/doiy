import type {
  AiEditClarifyRequest,
  AiEditClarifyResponse,
  AiEditReviewOperation,
  AiEditIntent,
  AiEditPlan,
  AiEditPlanReviewRequest,
  AiEditPlanReviewResponse,
  PlanStep,
  PlanStepStatus,
} from '@/shared/ipc'

export interface DocEditContext {
  originalMarkdown: string
  workingMarkdown: string
  editLog: Array<{ tool: string; description?: string; timestamp: number }>
  editOperations: AiEditReviewOperation[]
  hasReadDoc: boolean
  hasPlan: boolean
  hasVerified: boolean
  lastVerification: DocVerificationResult | null
  planIntent: AiEditIntent | null
  plan: AiEditPlan | null
  planSteps: PlanStep[]
  editRound: number
  userCommand: string
  emitPlanCreated: (plan: AiEditPlan, steps: PlanStep[]) => void
  emitPlanStepUpdate: (stepIndex: number, status: PlanStepStatus) => void
  emitReviewDraft: (draftMarkdown: string, operations: AiEditReviewOperation[]) => void
  requestPlanApproval: (req: AiEditPlanReviewRequest) => Promise<AiEditPlanReviewResponse>
  requestClarification: (req: AiEditClarifyRequest) => Promise<AiEditClarifyResponse>
  sessionPreferences: Map<string, string>
}

export type LocatedRange = {
  start: number
  end: number
  startLine: number
  endLine: number
  preview: string
}

export type PatchOperation = 'replace' | 'insert_before' | 'insert_after' | 'append' | 'rewrite'

export type PatchAnchor = {
  type: 'selection' | 'heading' | 'paragraph' | 'text' | 'line' | 'end'
  value?: string
  line?: number
}

export type DiffSummary = {
  addedLines: number
  removedLines: number
  changed: boolean
  beforeLineCount: number
  afterLineCount: number
}

export type DocVerificationResult = {
  passed: boolean
  issues: string[]
  warnings: string[]
  diff: DiffSummary
  checklist: string[]
  notes?: string
}
