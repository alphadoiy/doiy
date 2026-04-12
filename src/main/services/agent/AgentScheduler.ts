import { EventEmitter } from 'node:events'
import { randomUUID } from 'node:crypto'
import type { AgentOrchestrator } from './AgentOrchestrator'
import type { AgentScheduledTaskFiredPayload, AgentTaskType } from './types'

type ScheduledTask = {
  id: string
  taskType: AgentTaskType
  intervalMs: number
  nextRunAt: number
  enabled: boolean
}

type SchedulerEvents = {
  scheduledTaskFired: (payload: AgentScheduledTaskFiredPayload) => void
}

const DEFAULT_CHECK_INTERVAL_MS = 1_000

export class AgentScheduler {
  private readonly orchestrator: AgentOrchestrator
  private readonly emitter = new EventEmitter()
  private readonly tasks: ScheduledTask[] = []
  private timer: ReturnType<typeof setInterval> | null = null

  constructor(orchestrator: AgentOrchestrator) {
    this.orchestrator = orchestrator
  }

  start(): void {
    if (this.timer) return
    if (this.tasks.length === 0) {
      this.tasks.push({
        id: randomUUID(),
        taskType: 'lint',
        intervalMs: 4 * 60 * 60 * 1000,
        nextRunAt: Date.now() + 4 * 60 * 60 * 1000,
        enabled: true,
      })
    }

    this.timer = setInterval(() => this.tick(), DEFAULT_CHECK_INTERVAL_MS)
  }

  stop(): void {
    if (!this.timer) return
    clearInterval(this.timer)
    this.timer = null
  }

  onScheduledTaskFired(listener: SchedulerEvents['scheduledTaskFired']): () => void {
    this.emitter.on('scheduledTaskFired', listener)
    return () => this.emitter.off('scheduledTaskFired', listener)
  }

  private tick(): void {
    const now = Date.now()
    for (const task of this.tasks) {
      if (!task.enabled || now < task.nextRunAt) continue
      task.nextRunAt = now + task.intervalMs

      this.orchestrator.startJob({
        taskType: task.taskType,
        payload: { trigger: 'scheduler', taskId: task.id },
      })

      this.emitter.emit('scheduledTaskFired', {
        taskId: task.id,
        taskType: task.taskType,
        firedAt: now,
      } satisfies AgentScheduledTaskFiredPayload)
    }
  }
}
