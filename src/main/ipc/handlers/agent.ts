import type { IpcMain, WebContents } from 'electron'
import { BrowserWindow } from 'electron'
import { randomUUID } from 'node:crypto'
import type {
  AgentRuntimeStatusChangedPayload,
  AgentStreamEvent,
  IpcError,
  StartAgentQueryStreamInput,
} from '@/shared/ipc'
import { IPC_CHANNELS } from '../channels'
import { fail, ok } from '../response'
import { getAgentOrchestrator, getAgentScheduler } from '../../services/agent'
import { getLogger } from '../../services/logging/LoggerService'
import type {
  AgentJob,
  AgentQueryRequest,
  AgentQueryResult,
  ListAgentJobsInput,
  StartAgentJobInput,
} from '../../services/agent/types'

interface GetJobPayload {
  jobId: string
}

interface CancelJobPayload {
  jobId: string
}

type QueryStreamPayload = StartAgentQueryStreamInput

interface CancelQueryStreamPayload {
  streamId: string
}

type ActiveQueryStream = {
  streamId: string
  jobId: string
  sender: WebContents
  clientViewId?: string
  seq: number
}

const logger = getLogger('ipc.agent')

function isTerminalJobStatus(status: AgentJob['status']): status is 'succeeded' | 'failed' | 'cancelled' {
  return status === 'succeeded' || status === 'failed' || status === 'cancelled'
}

function parseAgentQueryResult(job: AgentJob): AgentQueryResult | undefined {
  const raw = job.result
  if (!raw || typeof raw !== 'object') {
    logger.warn({ jobId: job.id, runId: job.runId }, 'query result payload missing')
    return undefined
  }

  const answer = (raw as Record<string, unknown>).answer
  const citations = (raw as Record<string, unknown>).citations
  const runId = (raw as Record<string, unknown>).runId

  if (typeof answer !== 'string' || !Array.isArray(citations) || typeof runId !== 'string') {
    logger.warn({
      jobId: job.id,
      runId: job.runId,
      hasAnswer: typeof answer === 'string',
      hasCitations: Array.isArray(citations),
      hasRunId: typeof runId === 'string',
    }, 'query result payload shape invalid')
    return undefined
  }

  return {
    answer,
    citations: citations as AgentQueryResult['citations'],
    runId,
  }
}

function toIpcError(code: string, message: string, details?: unknown): IpcError {
  return { code, message, details }
}

function emitStreamEvent(sender: WebContents, streamEvent: AgentStreamEvent): boolean {
  try {
    sender.send(IPC_CHANNELS.agentQueryStreamEvent, streamEvent)
    return true
  } catch {
    return false
  }
}

export function registerAgentHandlers(ipcMain: IpcMain): void {
  const orchestrator = getAgentOrchestrator()
  const scheduler = getAgentScheduler()

  const activeStreamsById = new Map<string, ActiveQueryStream>()
  const streamIdsByJobId = new Map<string, Set<string>>()

  const removeActiveStream = (streamId: string): void => {
    const active = activeStreamsById.get(streamId)
    if (!active) return

    activeStreamsById.delete(streamId)
    const bucket = streamIdsByJobId.get(active.jobId)
    if (!bucket) return

    bucket.delete(streamId)
    if (bucket.size === 0) {
      streamIdsByJobId.delete(active.jobId)
    }
  }

  const emitCompleteForActiveStream = (job: AgentJob, active: ActiveQueryStream): void => {
    if (!isTerminalJobStatus(job.status)) return

    let finishReason: 'stop' | 'length' | 'cancelled' | 'error' = 'stop'
    let error: IpcError | undefined

    if (job.status === 'cancelled') {
      finishReason = 'cancelled'
    } else if (job.status === 'failed') {
      finishReason = 'error'
      error = toIpcError(
        job.error?.code ?? 'AGENT_QUERY_FAILED',
        job.error?.message ?? 'Agent query failed.',
        job.error?.details,
      )
    }

    const final = finishReason === 'stop' ? parseAgentQueryResult(job) : undefined

    const completeEvent: AgentStreamEvent<'agent.query.complete'> = {
      eventId: randomUUID(),
      streamId: active.streamId,
      jobId: job.id,
      traceId: job.traceId,
      runId: job.runId,
      clientViewId: active.clientViewId,
      kind: 'agent.query.complete',
      stage: 'complete',
      seq: active.seq + 1,
      version: 1,
      timestamp: Date.now(),
      payload: {
        final,
        finishReason,
        ...(error ? { error } : {}),
      },
    }

    emitStreamEvent(active.sender, completeEvent)
    removeActiveStream(active.streamId)
  }

  const subscribedWebContents = new Set<WebContents>()

  const emitToSubscribers = (channel: string, payload: unknown): void => {
    for (const wc of subscribedWebContents) {
      if (wc.isDestroyed()) {
        subscribedWebContents.delete(wc)
        continue
      }
      wc.send(channel, payload)
    }
  }

  // Auto-subscribe the focused window for status/log broadcasts
  const trackSender = (sender: WebContents): void => {
    if (!subscribedWebContents.has(sender)) {
      subscribedWebContents.add(sender)
      sender.once('destroyed', () => subscribedWebContents.delete(sender))
    }
  }

  orchestrator.onStatusChanged((payload) => {
    emitToSubscribers(IPC_CHANNELS.agentTaskStatusChanged, payload)

    if (!isTerminalJobStatus(payload.status)) {
      return
    }

    const streamIds = streamIdsByJobId.get(payload.jobId)
    if (!streamIds || streamIds.size === 0) {
      return
    }

    const job = orchestrator.getJob(payload.jobId)
    if (!job) {
      for (const streamId of Array.from(streamIds)) {
        removeActiveStream(streamId)
      }
      return
    }

    for (const streamId of Array.from(streamIds)) {
      const active = activeStreamsById.get(streamId)
      if (!active) {
        removeActiveStream(streamId)
        continue
      }
      emitCompleteForActiveStream(job, active)
    }
  })

  orchestrator.onLogAppended((payload) => {
    emitToSubscribers(IPC_CHANNELS.agentTaskLogAppended, payload)
  })

  orchestrator.onRuntimeStatusChanged((payload: AgentRuntimeStatusChangedPayload) => {
    emitToSubscribers(IPC_CHANNELS.agentRuntimeStatusChanged, payload)
  })

  orchestrator.onQueryStreamUpdate((payload) => {
    const streamIds = streamIdsByJobId.get(payload.jobId)
    if (!streamIds || streamIds.size === 0) return
    const job = orchestrator.getJob(payload.jobId)
    if (!job) return

    for (const streamId of Array.from(streamIds)) {
      const active = activeStreamsById.get(streamId)
      if (!active) {
        removeActiveStream(streamId)
        continue
      }

      active.seq += 1
      const streamEvent: AgentStreamEvent = {
        eventId: randomUUID(),
        streamId: active.streamId,
        jobId: payload.jobId,
        traceId: job.traceId,
        runId: payload.runId,
        clientViewId: active.clientViewId,
        kind: payload.kind,
        stage: 'update',
        seq: active.seq,
        version: 1,
        timestamp: Date.now(),
        payload: payload.payload as AgentStreamEvent['payload'],
      }
      emitStreamEvent(active.sender, streamEvent)
    }
  })

  scheduler.onScheduledTaskFired((payload) => {
    emitToSubscribers(IPC_CHANNELS.agentScheduledTaskFired, payload)
  })

  ipcMain.handle(IPC_CHANNELS.agentStartJob, (event, payload?: StartAgentJobInput) => {
    trackSender(event.sender)
    if (!payload?.taskType) {
      return fail('INVALID_PAYLOAD', 'taskType is required.')
    }

    try {
      const job = orchestrator.startJob(payload)
      return ok({ job })
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Unknown error'
      return fail('AGENT_START_JOB_FAILED', msg)
    }
  })

  ipcMain.handle(IPC_CHANNELS.agentGetJob, (_event, payload?: GetJobPayload) => {
    if (!payload?.jobId) {
      return fail('INVALID_PAYLOAD', 'jobId is required.')
    }

    try {
      const job = orchestrator.getJob(payload.jobId)
      if (!job) return fail('JOB_NOT_FOUND', 'Job not found.')
      return ok({ job })
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Unknown error'
      return fail('AGENT_GET_JOB_FAILED', msg)
    }
  })

  ipcMain.handle(IPC_CHANNELS.agentListJobs, (_event, payload?: ListAgentJobsInput) => {
    try {
      const jobs = orchestrator.listJobs(payload)
      return ok({ jobs })
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Unknown error'
      return fail('AGENT_LIST_JOBS_FAILED', msg)
    }
  })

  ipcMain.handle(IPC_CHANNELS.agentCancelJob, (_event, payload?: CancelJobPayload) => {
    if (!payload?.jobId) {
      return fail('INVALID_PAYLOAD', 'jobId is required.')
    }

    try {
      const success = orchestrator.cancelJob(payload.jobId)
      if (!success) return fail('JOB_CANCEL_FAILED', 'Job cannot be cancelled.')
      return ok({ success, jobId: payload.jobId })
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Unknown error'
      return fail('AGENT_CANCEL_JOB_FAILED', msg)
    }
  })

  ipcMain.handle(IPC_CHANNELS.agentQuery, async (_event, payload?: AgentQueryRequest) => {
    if (!payload?.question || typeof payload.question !== 'string') {
      return fail('INVALID_PAYLOAD', 'question is required.')
    }

    try {
      const result = await orchestrator.runQuery(payload)
      return ok({ result })
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Unknown error'
      return fail('AGENT_QUERY_FAILED', msg)
    }
  })

  ipcMain.handle(IPC_CHANNELS.agentQueryStream, (event, payload?: QueryStreamPayload) => {
    trackSender(event.sender)
    const question = payload?.question?.trim()
    if (!question) {
      return fail('INVALID_PAYLOAD', 'question is required.')
    }

    try {
      const job = orchestrator.startJob({
        taskType: 'query',
        payload: {
          question,
          contextDocumentIds: payload?.contextDocumentIds,
          mode: payload?.mode,
          pipelineMode: payload?.pipelineMode,
          wikiWriteback: payload?.wikiWriteback,
        },
        idempotencyKey: payload?.idempotencyKey,
      })

      const streamId = randomUUID()
      const mode: 'global' | 'focused' = payload?.mode === 'focused' ? 'focused' : 'global'
      const active: ActiveQueryStream = {
        streamId,
        jobId: job.id,
        sender: event.sender,
        clientViewId: payload?.clientViewId,
        seq: 0,
      }
      activeStreamsById.set(streamId, active)
      const streamIds = streamIdsByJobId.get(job.id) ?? new Set<string>()
      streamIds.add(streamId)
      streamIdsByJobId.set(job.id, streamIds)

      const startEvent: AgentStreamEvent<'agent.query.start'> = {
        eventId: randomUUID(),
        streamId,
        jobId: job.id,
        traceId: job.traceId,
        runId: job.runId,
        clientViewId: payload?.clientViewId,
        kind: 'agent.query.start',
        stage: 'start',
        seq: 0,
        version: 1,
        timestamp: Date.now(),
        payload: {
          question,
          mode,
          contextDocumentIds: payload?.contextDocumentIds,
        },
      }

      emitStreamEvent(event.sender, startEvent)

      if (isTerminalJobStatus(job.status)) {
        emitCompleteForActiveStream(job, active)
      }

      return ok({ streamId, job })
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Unknown error'
      return fail('AGENT_QUERY_STREAM_FAILED', msg)
    }
  })

  ipcMain.handle(IPC_CHANNELS.agentCancelQueryStream, (_event, payload?: CancelQueryStreamPayload) => {
    if (!payload?.streamId) {
      return fail('INVALID_PAYLOAD', 'streamId is required.')
    }

    const active = activeStreamsById.get(payload.streamId)
    if (!active) {
      return ok({ success: false, streamId: payload.streamId })
    }

    try {
      const success = orchestrator.cancelJob(active.jobId)
      if (!success) {
        removeActiveStream(payload.streamId)
        return ok({ success: false, streamId: payload.streamId })
      }
      return ok({ success: true, streamId: payload.streamId })
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Unknown error'
      return fail('AGENT_CANCEL_QUERY_STREAM_FAILED', msg)
    }
  })

  ipcMain.handle(IPC_CHANNELS.agentRebuildIndex, () => {
    try {
      const job = orchestrator.startJob({ taskType: 'rebuild_index', payload: { trigger: 'manual' } })
      return ok({ job })
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Unknown error'
      return fail('AGENT_REBUILD_INDEX_FAILED', msg)
    }
  })

  ipcMain.handle(IPC_CHANNELS.agentRunLint, () => {
    try {
      const job = orchestrator.startJob({ taskType: 'lint', payload: { trigger: 'manual' } })
      return ok({ job })
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Unknown error'
      return fail('AGENT_RUN_LINT_FAILED', msg)
    }
  })

  ipcMain.handle(IPC_CHANNELS.agentGetRuntimeStatus, (event) => {
    trackSender(event.sender)
    try {
      return ok(orchestrator.getRuntimeStatus())
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Unknown error'
      return fail('AGENT_RUNTIME_STATUS_FAILED', msg)
    }
  })
}
