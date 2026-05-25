import type {
  DoiyAgentBrain,
  DoiyAgentContext,
  DoiyAgentEvent,
  DoiyAgentInstruction,
  DoiyAgentState,
  DoiyInstructionExecutor,
  DoiyInstructionExecutorResult,
} from './types'

export interface DoiyAgentRuntimeOptions {
  executors?: Partial<Record<DoiyAgentInstruction['type'], DoiyInstructionExecutor>>
  onEvent?: (event: DoiyAgentEvent) => void
  now?: () => number
}

function createEvent(
  state: DoiyAgentState,
  type: DoiyAgentEvent['type'],
  payload?: unknown,
  now: () => number = () => Date.now(),
): DoiyAgentEvent {
  return {
    operationId: state.operationId,
    stepCount: state.stepCount,
    timestamp: now(),
    type,
    payload,
  }
}

function normalizeInstructions(
  instructions: DoiyAgentInstruction | DoiyAgentInstruction[],
): DoiyAgentInstruction[] {
  return Array.isArray(instructions) ? instructions : [instructions]
}

function cloneState(state: DoiyAgentState): DoiyAgentState {
  return structuredClone(state)
}

function normalizeError(error: unknown): { code: string; message: string } {
  const raw = error instanceof Error ? error.message : String(error)
  const match = raw.match(/^([A-Z0-9_]+):\s*(.+)$/)
  if (match) {
    return {
      code: match[1],
      message: match[2],
    }
  }
  return {
    code: 'DOIY_AGENT_RUNTIME_ERROR',
    message: raw,
  }
}

function runtimeStatusFromAgentStatus(status: DoiyAgentState['status']): DoiyAgentState['runtimeStatus'] {
  switch (status) {
    case 'idle':
      return 'idle'
    case 'running':
      return 'running'
    case 'waiting_for_approval':
      return 'waiting_for_approval'
    case 'waiting_for_clarification':
      return 'waiting_for_clarification'
    case 'done':
      return 'succeeded'
    case 'error':
      return 'failed'
    case 'interrupted':
      return 'interrupted'
  }
}

export class DoiyAgentRuntime {
  private readonly executors: Record<DoiyAgentInstruction['type'], DoiyInstructionExecutor>
  private readonly onEvent?: (event: DoiyAgentEvent) => void
  private readonly now: () => number

  constructor(
    private readonly brain: DoiyAgentBrain,
    options?: DoiyAgentRuntimeOptions,
  ) {
    this.now = options?.now ?? (() => Date.now())
    this.onEvent = options?.onEvent
    this.executors = {
      call_llm: this.unsupportedExecutor('call_llm'),
      call_tool: this.unsupportedExecutor('call_tool'),
      call_tools_batch: this.unsupportedExecutor('call_tools_batch'),
      compress_context: this.unsupportedExecutor('compress_context'),
      create_plan: this.createPlanExecutor,
      finish: this.finishExecutor,
      request_clarification: this.requestClarificationExecutor,
      request_user_approval: this.requestUserApprovalExecutor,
      run_job: this.unsupportedExecutor('run_job'),
      spawn_sub_agent: this.unsupportedExecutor('spawn_sub_agent'),
      update_plan_step: this.updatePlanStepExecutor,
      ...options?.executors,
    }
  }

  private emit(
    events: DoiyAgentEvent[],
    state: DoiyAgentState,
    type: DoiyAgentEvent['type'],
    payload?: unknown,
  ): void {
    const nextEvent = createEvent(state, type, payload, this.now)
    events.push(nextEvent)
    this.onEvent?.(nextEvent)
  }

  static createInitialState(input: {
    operationId: string
    messages?: unknown[]
    maxSteps?: number
    metadata?: Record<string, unknown>
  }): DoiyAgentState {
    const now = Date.now()
    return {
      createdAt: now,
      maxSteps: input.maxSteps,
      messages: input.messages ?? [],
      metadata: input.metadata,
      operationId: input.operationId,
      phase: 'init',
      activeToolCalls: {},
      runtimeStatus: 'idle',
      status: 'idle',
      stepCount: 0,
      toolResults: [],
      usage: {
        inputTokens: 0,
        outputTokens: 0,
        stepCount: 0,
        toolCallCount: 0,
        totalTokens: 0,
      },
      updatedAt: now,
    }
  }

  static createApprovalResume(input: {
    state: DoiyAgentState
    approved: boolean
    reason?: string
  }): { state: DoiyAgentState; context: DoiyAgentContext } {
    const now = Date.now()
    const toolCall = input.state.pendingApproval?.toolCall
    const rejectedToolResult = !input.approved && toolCall
      ? {
          content: [{
            text: input.reason?.trim() || 'User rejected this tool call. Continue without executing it.',
            type: 'text',
          }],
          details: {},
          isError: true,
          role: 'toolResult',
          timestamp: now,
          toolCallId: toolCall.id,
          toolName: toolCall.name,
        }
      : undefined
    return {
      context: {
        operationId: input.state.operationId,
        phase: 'approval_result',
        payload: {
          approved: input.approved,
          reason: input.reason,
          toolCall,
        },
      },
      state: {
        ...input.state,
        messages: rejectedToolResult
          ? [...input.state.messages, rejectedToolResult]
          : input.state.messages,
        pendingApproval: undefined,
        phase: 'approval_result',
        runtimeStatus: 'running',
        status: 'running',
        updatedAt: now,
      },
    }
  }

  async step(
    state: DoiyAgentState,
    context?: DoiyAgentContext,
  ): Promise<DoiyInstructionExecutorResult> {
    const workingState = cloneState(state)
    workingState.status = workingState.status === 'idle' ? 'running' : workingState.status
    workingState.runtimeStatus = runtimeStatusFromAgentStatus(workingState.status)
    workingState.stepCount += 1
    workingState.usage = {
      ...workingState.usage,
      stepCount: workingState.stepCount,
    }
    workingState.updatedAt = this.now()

    const runtimeContext: DoiyAgentContext = context ?? {
      operationId: workingState.operationId,
      phase: workingState.phase,
    }

    if (workingState.maxSteps && workingState.stepCount > workingState.maxSteps) {
      return this.finishExecutor(
        { reason: 'max_steps_exceeded', type: 'finish' },
        workingState,
        runtimeContext,
      )
    }

    try {
      const planned = await this.brain.decide(runtimeContext, workingState)
      const instructions = normalizeInstructions(planned)
      let currentState = workingState
      let nextContext: DoiyAgentContext | undefined
      const events: DoiyAgentEvent[] = []
      this.emit(events, currentState, 'step_started', runtimeContext)

      for (const instruction of instructions) {
        const executor = this.executors[instruction.type]
        const instructionState: DoiyAgentState = {
          ...currentState,
          currentInstruction: {
            startedAt: this.now(),
            type: instruction.type,
          },
          runtimeStatus: 'running',
          updatedAt: this.now(),
        }
        this.emit(events, instructionState, 'instruction_started', instructionState.currentInstruction)
        const result = await executor(instruction, currentState, runtimeContext)
        currentState = result.state
        events.push(...(result.events ?? []))
        nextContext = result.nextContext ?? nextContext
        const completedInstructionState: DoiyAgentState = {
          ...currentState,
          currentInstruction: undefined,
          runtimeStatus: runtimeStatusFromAgentStatus(currentState.status),
          updatedAt: this.now(),
        }
        currentState = completedInstructionState
        this.emit(events, currentState, 'instruction_completed', { type: instruction.type, status: currentState.status })

        if (
          currentState.status === 'waiting_for_approval' ||
          currentState.status === 'waiting_for_clarification' ||
          currentState.status === 'done' ||
          currentState.status === 'error' ||
          currentState.status === 'interrupted'
        ) {
          break
        }
      }

      this.emit(events, currentState, 'step_completed', { status: currentState.status })
      return { events, nextContext, state: currentState }
    } catch (error) {
      const normalizedError = normalizeError(error)
      const failedState: DoiyAgentState = {
        ...workingState,
        error: normalizedError,
        runtimeStatus: 'failed',
        status: 'error',
        updatedAt: this.now(),
      }
      const events: DoiyAgentEvent[] = []
      this.emit(events, failedState, 'error', failedState.error)
      return {
        events,
        state: failedState,
      }
    }
  }

  async run(
    initialState: DoiyAgentState,
    initialContext?: DoiyAgentContext,
  ): Promise<DoiyInstructionExecutorResult> {
    let state = initialState
    let context = initialContext
    const events: DoiyAgentEvent[] = []

    while (state.status !== 'done' && state.status !== 'error') {
      const result = await this.step(state, context)
      state = result.state
      context = result.nextContext
      events.push(...(result.events ?? []))

      if (!context) break
      if (state.status === 'waiting_for_approval' || state.status === 'waiting_for_clarification') break
    }

    return { events, nextContext: context, state }
  }

  private unsupportedExecutor(type: DoiyAgentInstruction['type']): DoiyInstructionExecutor {
    return async () => {
      throw new Error(`No Doiy agent executor registered for instruction: ${type}`)
    }
  }

  private createPlanExecutor: DoiyInstructionExecutor = async (instruction, state, context) => {
    if (instruction.type !== 'create_plan') return { state }
    const nextState: DoiyAgentState = {
      ...state,
      phase: 'plan_result',
      plan: instruction.payload,
      runtimeStatus: 'running',
      status: 'running',
      updatedAt: this.now(),
    }
    const events: DoiyAgentEvent[] = []
    this.emit(events, nextState, 'plan_created', instruction.payload)
    return {
      events,
      nextContext: {
        operationId: context.operationId,
        phase: 'plan_result',
        payload: { plan: instruction.payload },
      },
      state: nextState,
    }
  }

  private updatePlanStepExecutor: DoiyInstructionExecutor = async (instruction, state, context) => {
    if (instruction.type !== 'update_plan_step') return { state }
    const nextPlan = state.plan
      ? {
          ...state.plan,
          steps: state.plan.steps.map((step) =>
            step.id === instruction.payload.stepId
              ? { ...step, status: instruction.payload.status }
              : step,
          ),
        }
      : undefined

    const nextState: DoiyAgentState = {
      ...state,
      phase: 'plan_result',
      plan: nextPlan,
      runtimeStatus: 'running',
      status: 'running',
      updatedAt: this.now(),
    }
    const events: DoiyAgentEvent[] = []
    this.emit(events, nextState, 'plan_step_updated', instruction.payload)
    return {
      events,
      nextContext: {
        operationId: context.operationId,
        phase: 'plan_result',
        payload: { plan: nextPlan, update: instruction.payload },
      },
      state: nextState,
    }
  }

  private requestUserApprovalExecutor: DoiyInstructionExecutor = async (instruction, state) => {
    if (instruction.type !== 'request_user_approval') return { state }
    const pendingApproval = {
      ...instruction.payload,
      remainingRequests: undefined,
    }
    const nextState: DoiyAgentState = {
      ...state,
      pendingApproval,
      pendingApprovalQueue: instruction.payload.remainingRequests ?? state.pendingApprovalQueue ?? [],
      runtimeStatus: 'waiting_for_approval',
      status: 'waiting_for_approval',
      updatedAt: this.now(),
    }
    const events: DoiyAgentEvent[] = []
    this.emit(events, nextState, 'approval_requested', pendingApproval)
    return {
      events,
      state: nextState,
    }
  }

  private requestClarificationExecutor: DoiyInstructionExecutor = async (instruction, state) => {
    if (instruction.type !== 'request_clarification') return { state }
    const nextState: DoiyAgentState = {
      ...state,
      pendingClarification: instruction.payload,
      runtimeStatus: 'waiting_for_clarification',
      status: 'waiting_for_clarification',
      updatedAt: this.now(),
    }
    const events: DoiyAgentEvent[] = []
    this.emit(events, nextState, 'clarification_requested', instruction.payload)
    return {
      events,
      state: nextState,
    }
  }

  private finishExecutor: DoiyInstructionExecutor = async (instruction, state) => {
    const nextState: DoiyAgentState = {
      ...state,
      phase: state.phase,
      runtimeStatus: 'succeeded',
      status: 'done',
      updatedAt: this.now(),
    }
    const events: DoiyAgentEvent[] = []
    this.emit(
      events,
      nextState,
      'finished',
      instruction.type === 'finish' ? instruction.reason : undefined,
    )
    return {
      events,
      state: nextState,
    }
  }
}
