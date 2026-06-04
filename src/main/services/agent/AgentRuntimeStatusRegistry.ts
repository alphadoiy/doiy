import { EventEmitter } from 'node:events'
import type {
  AgentRuntimeStatus,
  AgentRuntimeStatusChangedPayload,
  AgentRuntimeStatusListResult,
  AgentRuntimeStatusSnapshot,
  AgentRuntimeToolCallSnapshot,
  AgentRuntimeUsageSnapshot,
  IpcError,
  PiAgentStreamEvent,
} from '@/shared/ipc'
import { asRecord, stringifyPreview } from '@/shared/textPreview'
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

  handlePiEvent(identity: RuntimeIdentity, event: PiAgentStreamEvent): AgentRuntimeStatusSnapshot {
    if (!this.active.has(identity.operationId)) {
      this.start(identity)
    }

    const current = this.active.get(identity.operationId)
    if (!current) {
      throw new Error(`Agent runtime snapshot missing: ${identity.operationId}`)
    }

    const now = Date.now()
    const next: Partial<AgentRuntimeStatusSnapshot> = {
      runId: identity.runId ?? current.runId,
      jobId: identity.jobId ?? current.jobId,
      taskType: identity.taskType ?? current.taskType,
      usage: {
        ...current.usage,
        durationMs: current.startedAt ? now - current.startedAt : current.usage.durationMs,
      },
    }

    switch (event.type) {
      case 'agent_start':
      case 'turn_start':
      case 'message_start': {
        next.status = 'running'
        next.phase = event.type
        break
      }
      case 'message_update': {
        next.status = 'running'
        next.phase = 'message_update'
        break
      }
      case 'tool_execution_start':
      case 'tool_execution_update': {
        const previous = current.activeToolCalls[event.toolCallId]
        const inputPreview = event.args !== undefined ? stringifyPreview(event.args) : previous?.inputPreview
        next.status = 'running'
        next.phase = event.type
        next.activeToolCalls = {
          ...current.activeToolCalls,
          [event.toolCallId]: {
            inputPreview,
            startedAt: previous?.startedAt ?? now,
            status: event.type === 'tool_execution_start' ? 'running' : previous?.status ?? 'running',
            toolCallId: event.toolCallId,
            toolName: event.toolName,
            updatedAt: now,
          },
        }
        break
      }
      case 'tool_execution_end': {
        const previous = current.activeToolCalls[event.toolCallId]
        const toolSnapshot: AgentRuntimeToolCallSnapshot = {
          ...previous,
          error: event.isError
            ? toIpcError('DOIY_TOOL_EXECUTION_FAILED', stringifyPreview(event.result) || 'Tool execution failed.')
            : undefined,
          outputPreview: event.isError ? previous?.outputPreview : stringifyPreview(event.result),
          startedAt: previous?.startedAt ?? now,
          status: event.isError ? 'failed' : 'succeeded',
          toolCallId: event.toolCallId,
          toolName: event.toolName,
          updatedAt: now,
        }
        next.phase = 'tool_execution_end'
        next.activeToolCalls = {
          ...current.activeToolCalls,
          [event.toolCallId]: toolSnapshot,
        }
        next.usage = {
          ...next.usage!,
          toolCallCount: current.usage.toolCallCount + 1,
        }
        break
      }
      case 'message_end': {
        const message = event.message
        next.phase = 'message_end'
        if (message.role === 'assistant') {
          const usage = asRecord(message.usage)
          const inputTokens = readUsageValue(usage, 'input', 'inputTokens', 'promptTokens')
          const outputTokens = readUsageValue(usage, 'output', 'outputTokens', 'completionTokens')
          const totalTokens = readUsageValue(usage, 'totalTokens', 'total')
          next.usage = {
            ...next.usage!,
            inputTokens: current.usage.inputTokens + inputTokens,
            outputTokens: current.usage.outputTokens + outputTokens,
            totalTokens: current.usage.totalTokens + totalTokens,
          }
          if (typeof message.errorMessage === 'string' && message.errorMessage) {
            next.currentInstruction = undefined
            next.error = toIpcError('DOIY_LLM_ERROR', message.errorMessage)
            next.finishedAt = now
            next.status = 'failed'
          }
        }
        break
      }
      case 'agent_end': {
        next.currentInstruction = undefined
        next.finishedAt = now
        next.phase = 'agent_end'
        next.status = 'succeeded'
        break
      }
      case 'turn_end': {
        next.phase = 'turn_end'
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
