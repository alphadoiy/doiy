import { EventEmitter } from 'node:events'
import type {
  AgentRuntimeStatus,
  AgentRuntimeStatusChangedPayload,
  AgentRuntimeStatusListResult,
  AgentRuntimeStatusSnapshot,
  AgentRuntimeToolCallSnapshot,
  AgentRuntimeUsageSnapshot,
  IpcError,
} from '@/shared/ipc'
import { asRecord, stringifyPreview } from '@/shared/textPreview'
import type { DoiyAgentEvent } from './runtime'
import type { AgentTaskType } from './types'

const MAX_RECENT_SNAPSHOTS = 50

type RegistryEvents = {
  statusChanged: (payload: AgentRuntimeStatusChangedPayload) => void
}

type RuntimeIdentity = {
  operationId: string
  jobId?: string
  runId?: string
  taskType?: AgentTaskType
  metadata?: Record<string, unknown>
}

function createInitialUsage(): AgentRuntimeUsageSnapshot {
  return {
    inputTokens: 0,
    outputTokens: 0,
    stepCount: 0,
    toolCallCount: 0,
    totalTokens: 0,
  }
}

function isTerminalStatus(status: AgentRuntimeStatus): boolean {
  return status === 'cancelled' || status === 'succeeded' || status === 'failed' || status === 'interrupted'
}

function toIpcError(code: string, message: string, details?: unknown): IpcError {
  return { code, message, details }
}

function readNumber(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
}

function readUsageValue(usage: Record<string, unknown> | null | undefined, ...keys: string[]): number {
  for (const key of keys) {
    const value = readNumber(usage?.[key])
    if (value > 0) return value
  }
  return 0
}

function normalizeError(value: unknown, fallbackCode: string, fallbackMessage: string): IpcError {
  const record = asRecord(value)
  const code = typeof record?.code === 'string' ? record.code : fallbackCode
  const message = typeof record?.message === 'string' ? record.message : fallbackMessage
  return toIpcError(code, message, record?.details)
}

function phaseFromEvent(event: DoiyAgentEvent, previous: string): string {
  const payload = asRecord(event.payload)
  const phase = typeof payload?.phase === 'string' ? payload.phase : undefined
  return phase ?? previous
}

function toolCallFromPayload(payload: unknown): { id: string; name: string; arguments?: unknown } | null {
  const record = asRecord(payload)
  const id = typeof record?.id === 'string'
    ? record.id
    : typeof record?.toolCallId === 'string'
      ? record.toolCallId
      : undefined
  const name = typeof record?.name === 'string'
    ? record.name
    : typeof record?.toolName === 'string'
      ? record.toolName
      : undefined
  if (!id || !name) return null
  return { id, name, arguments: record?.arguments }
}

export class AgentRuntimeStatusRegistry {
  private readonly active = new Map<string, AgentRuntimeStatusSnapshot>()
  private readonly recent = new Map<string, AgentRuntimeStatusSnapshot>()
  private readonly emitter = new EventEmitter()

  onStatusChanged(listener: RegistryEvents['statusChanged']): () => void {
    this.emitter.on('statusChanged', listener)
    return () => this.emitter.off('statusChanged', listener)
  }

  list(): AgentRuntimeStatusListResult {
    return {
      active: Array.from(this.active.values()).sort((a, b) => b.updatedAt - a.updatedAt),
      recent: Array.from(this.recent.values()).sort((a, b) => b.updatedAt - a.updatedAt),
    }
  }

  start(input: RuntimeIdentity): AgentRuntimeStatusSnapshot {
    const now = Date.now()
    const existing = this.active.get(input.operationId) ?? this.recent.get(input.operationId)
    const snapshot: AgentRuntimeStatusSnapshot = {
      activeToolCalls: existing?.activeToolCalls ?? {},
      createdAt: existing?.createdAt ?? now,
      id: input.operationId,
      jobId: input.jobId,
      metadata: input.metadata,
      operationId: input.operationId,
      phase: 'init',
      runId: input.runId,
      startedAt: existing?.startedAt ?? now,
      status: 'starting',
      taskType: input.taskType,
      updatedAt: now,
      usage: existing?.usage ?? createInitialUsage(),
    }
    this.recent.delete(input.operationId)
    this.active.set(input.operationId, snapshot)
    this.emit(snapshot)
    return snapshot
  }

  markCancellingByJobId(jobId: string): void {
    for (const snapshot of this.active.values()) {
      if (snapshot.jobId !== jobId) continue
      this.update(snapshot.operationId, {
        currentInstruction: undefined,
        status: 'cancelling',
      })
    }
  }

  markTerminalByJobId(jobId: string, status: Extract<AgentRuntimeStatus, 'cancelled' | 'failed' | 'succeeded'>, error?: IpcError): void {
    for (const snapshot of Array.from(this.active.values())) {
      if (snapshot.jobId !== jobId) continue
      this.update(snapshot.operationId, {
        currentInstruction: undefined,
        error,
        finishedAt: Date.now(),
        status,
      })
    }
  }

  handleEvent(identity: RuntimeIdentity, event: DoiyAgentEvent): AgentRuntimeStatusSnapshot {
    if (!this.active.has(identity.operationId)) {
      this.start(identity)
    }

    const current = this.active.get(identity.operationId)
    if (!current) {
      throw new Error(`Agent runtime snapshot missing: ${identity.operationId}`)
    }

    const now = event.timestamp
    const next: Partial<AgentRuntimeStatusSnapshot> = {
      phase: phaseFromEvent(event, current.phase),
      runId: identity.runId ?? current.runId,
      jobId: identity.jobId ?? current.jobId,
      taskType: identity.taskType ?? current.taskType,
      usage: {
        ...current.usage,
        durationMs: current.startedAt ? now - current.startedAt : current.usage.durationMs,
        stepCount: Math.max(current.usage.stepCount, event.stepCount),
      },
    }

    switch (event.type) {
      case 'step_started': {
        next.status = 'running'
        break
      }
      case 'instruction_started': {
        const payload = asRecord(event.payload)
        next.status = 'running'
        next.currentInstruction = {
          label: typeof payload?.label === 'string' ? payload.label : undefined,
          startedAt: now,
          type: typeof payload?.type === 'string' ? payload.type : 'unknown',
        }
        break
      }
      case 'instruction_completed': {
        next.currentInstruction = undefined
        break
      }
      case 'llm_completed': {
        const payload = asRecord(event.payload)
        const usage = asRecord(payload?.usage)
        next.phase = 'llm_result'
        const inputTokens = readUsageValue(usage, 'input', 'inputTokens', 'promptTokens')
        const outputTokens = readUsageValue(usage, 'output', 'outputTokens', 'completionTokens')
        const totalTokens = readUsageValue(usage, 'totalTokens', 'total')
        next.usage = {
          ...next.usage!,
          inputTokens: current.usage.inputTokens + inputTokens,
          outputTokens: current.usage.outputTokens + outputTokens,
          totalTokens: current.usage.totalTokens + totalTokens,
        }
        if (payload?.finishReason === 'error' || payload?.finishReason === 'aborted') {
          next.status = 'failed'
          next.error = normalizeError(payload, 'DOIY_LLM_ERROR', 'LLM execution failed.')
        }
        break
      }
      case 'tool_call_detected':
      case 'tool_call_delta':
      case 'tool_call_started': {
        const toolCall = toolCallFromPayload(event.payload)
        if (!toolCall) break
        const previous = current.activeToolCalls[toolCall.id]
        const status = event.type === 'tool_call_delta'
          ? previous?.status === 'running'
            ? 'running'
            : 'input_streaming'
          : event.type === 'tool_call_started'
            ? 'running'
            : previous?.status === 'input_streaming'
              ? 'input_streaming'
              : 'detected'
        next.activeToolCalls = {
          ...current.activeToolCalls,
          [toolCall.id]: {
            inputPreview: toolCall.arguments !== undefined
              ? stringifyPreview(toolCall.arguments)
              : previous?.inputPreview,
            startedAt: previous?.startedAt ?? now,
            status,
            toolCallId: toolCall.id,
            toolName: toolCall.name,
            updatedAt: now,
          },
        }
        break
      }
      case 'tool_call_completed': {
        const record = asRecord(event.payload)
        next.phase = 'tool_result'
        const toolCallId = typeof record?.toolCallId === 'string' ? record.toolCallId : undefined
        const toolName = typeof record?.toolName === 'string' ? record.toolName : undefined
        if (!toolCallId || !toolName) break
        const previous = current.activeToolCalls[toolCallId]
        const ok = record?.ok === true
        const toolSnapshot: AgentRuntimeToolCallSnapshot = {
          ...previous,
          error: ok ? undefined : normalizeError(record?.error, 'DOIY_TOOL_EXECUTION_FAILED', 'Tool execution failed.'),
          outputPreview: ok ? stringifyPreview(record?.result) : previous?.outputPreview,
          startedAt: previous?.startedAt ?? now,
          status: ok ? 'succeeded' : 'failed',
          toolCallId,
          toolName,
          updatedAt: now,
        }
        next.activeToolCalls = {
          ...current.activeToolCalls,
          [toolCallId]: toolSnapshot,
        }
        next.usage = {
          ...next.usage!,
          toolCallCount: current.usage.toolCallCount + 1,
        }
        break
      }
      case 'approval_requested': {
        next.status = 'waiting_for_approval'
        break
      }
      case 'clarification_requested': {
        next.status = 'waiting_for_clarification'
        break
      }
      case 'finished': {
        next.currentInstruction = undefined
        next.finishedAt = now
        next.status = 'succeeded'
        break
      }
      case 'error': {
        next.currentInstruction = undefined
        next.error = normalizeError(event.payload, 'DOIY_AGENT_RUNTIME_ERROR', 'Agent runtime failed.')
        next.finishedAt = now
        next.status = 'failed'
        break
      }
      default:
        break
    }

    return this.update(identity.operationId, next, now)
  }

  private update(operationId: string, patch: Partial<AgentRuntimeStatusSnapshot>, timestamp = Date.now()): AgentRuntimeStatusSnapshot {
    const current = this.active.get(operationId) ?? this.recent.get(operationId)
    if (!current) throw new Error(`Agent runtime snapshot missing: ${operationId}`)
    const updatedAt = timestamp
    const next: AgentRuntimeStatusSnapshot = {
      ...current,
      ...patch,
      updatedAt,
      usage: {
        ...current.usage,
        ...patch.usage,
        durationMs: current.startedAt ? updatedAt - current.startedAt : patch.usage?.durationMs,
      },
    }

    if (isTerminalStatus(next.status)) {
      this.active.delete(operationId)
      this.recent.set(operationId, next)
      this.pruneRecent()
    } else {
      this.recent.delete(operationId)
      this.active.set(operationId, next)
    }

    this.emit(next)
    return next
  }

  private pruneRecent(): void {
    if (this.recent.size <= MAX_RECENT_SNAPSHOTS) return
    const sorted = Array.from(this.recent.values()).sort((a, b) => b.updatedAt - a.updatedAt)
    const keepIds = new Set(sorted.slice(0, MAX_RECENT_SNAPSHOTS).map((snapshot) => snapshot.operationId))
    for (const id of Array.from(this.recent.keys())) {
      if (!keepIds.has(id)) this.recent.delete(id)
    }
  }

  private emit(snapshot: AgentRuntimeStatusSnapshot): void {
    this.emitter.emit('statusChanged', {
      snapshot,
      updatedAt: Date.now(),
    } satisfies AgentRuntimeStatusChangedPayload)
  }
}
