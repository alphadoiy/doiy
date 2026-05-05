import { getLogger } from '../logging/LoggerService'
import { type WikiSourceSnapshot, WikiSourceService, toWikiSourceSnapshot } from './WikiSourceService'

const logger = getLogger('wiki.compile')

const sourceService = new WikiSourceService()

export async function scheduleWikiCompileForSource(sourceId: string, trigger: string): Promise<void> {
  const normalizedTrigger = trigger.trim() || 'unknown'
  let contentHash: string | undefined
  let sourceSnapshot: WikiSourceSnapshot | undefined
  try {
    const source = await sourceService.loadSource(sourceId, {
      allowWebLiveFetch: false,
      allowWebFallback: false,
    })
    contentHash = source.contentHash
    sourceSnapshot = toWikiSourceSnapshot(source)
  } catch (error) {
      logger.warn({
        stage: 'precompute-source-hash',
        sourceId,
        trigger: normalizedTrigger,
        status: 'skipped',
        errorCode: 'WIKI_SOURCE_HASH_PRECOMPUTE_FAILED',
        error: error instanceof Error ? error.message : String(error),
      }, 'failed to precompute wiki source hash, scheduling without idempotency key')
  }

  // Manual retry should always create a fresh compile job, even with the same content hash.
  const shouldUseIdempotency = normalizedTrigger !== 'manual'
  const idempotencyKey = shouldUseIdempotency && contentHash
    ? `wiki_compile:${sourceId}:${contentHash}`
    : undefined

  const { getAgentOrchestrator } = await import('../agent')
  const orchestrator = getAgentOrchestrator()
  const { job, deduped } = orchestrator.startJobWithMeta({
    taskType: 'wiki_compile',
    payload: {
      sourceId,
      contentHash,
      trigger: normalizedTrigger,
      sourceSnapshot,
    },
    idempotencyKey,
  })

  logger.info({
    stage: 'enqueue-compile',
    sourceId,
    trigger: normalizedTrigger,
    jobId: job.id,
    contentHash,
    idempotencyKey,
    status: deduped ? 'deduped' : 'queued',
  }, 'wiki compile scheduled')
}

export async function scheduleWikiCleanupForSource(sourceId: string, sourceName: string, trigger: string): Promise<string> {
  const normalizedTrigger = trigger.trim() || 'unknown'
  const normalizedName = sourceName.trim() || sourceId
  const { getAgentOrchestrator } = await import('../agent')
  const orchestrator = getAgentOrchestrator()
  const { job } = orchestrator.startJobWithMeta({
    taskType: 'wiki_cleanup',
    payload: {
      sourceId,
      sourceName: normalizedName,
      trigger: normalizedTrigger,
    },
  })

  logger.info({
    stage: 'enqueue-cleanup',
    sourceId,
    sourceName: normalizedName,
    trigger: normalizedTrigger,
    jobId: job.id,
    status: 'queued',
  }, 'wiki cleanup scheduled')

  return job.id
}
