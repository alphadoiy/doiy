import { getLogger } from '../logging/LoggerService'
import { type WikiSourceSnapshot, WikiSourceService, toWikiSourceSnapshot } from './WikiSourceService'

const logger = getLogger('wiki.compile')

const sourceService = new WikiSourceService()

export async function scheduleWikiCompileForSource(sourceId: string, trigger: string): Promise<void> {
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
      trigger,
      status: 'skipped',
      errorCode: 'WIKI_SOURCE_HASH_PRECOMPUTE_FAILED',
      error: error instanceof Error ? error.message : String(error),
    }, 'failed to precompute wiki source hash, scheduling without idempotency key')
  }

  const idempotencyKey = contentHash
    ? `wiki_compile:${sourceId}:${contentHash}`
    : undefined

  const { getAgentOrchestrator } = await import('../agent')
  const orchestrator = getAgentOrchestrator()
  orchestrator.startJob({
    taskType: 'wiki_compile',
    payload: {
      sourceId,
      contentHash,
      trigger,
      sourceSnapshot,
    },
    idempotencyKey,
  })

  logger.info({
    stage: 'enqueue-compile',
    sourceId,
    trigger,
    contentHash,
    idempotencyKey,
    status: 'queued',
  }, 'wiki compile scheduled')
}
