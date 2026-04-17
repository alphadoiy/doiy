import type { App } from 'electron'
import { resolveEmbeddingConfig } from '../agent/PiModelResolver'
import { getLogger } from '../logging/LoggerService'
import type { EmbeddingRequest, EmbeddingResponse } from './types'

const EMBEDDING_BATCH_SIZE = 16
const logger = getLogger('retrieval.embedding')

function normalizeBaseUrl(baseUrl: string): string {
  return baseUrl.replace(/\/+$/, '')
}

export class EmbeddingService {
  constructor(private readonly app: App) {}

  getModelName(): string {
    return resolveEmbeddingConfig(this.app).model
  }

  async embedBatch(inputs: EmbeddingRequest[]): Promise<EmbeddingResponse[]> {
    if (inputs.length === 0) return []

    const settings = resolveEmbeddingConfig(this.app)
    const token = settings.apiKey
    if (!settings.baseUrl.trim()) {
      throw new Error('Embedding Base URL is required.')
    }
    if (!settings.model.trim()) {
      throw new Error('Embedding model is required.')
    }

    const url = `${normalizeBaseUrl(settings.baseUrl)}/embeddings`
    const responses: EmbeddingResponse[] = []
    logger.info({
      batchInputCount: inputs.length,
      model: settings.model,
      baseUrl: settings.baseUrl,
      dimensions: settings.dimensions,
    }, 'embedding request started')

    for (let i = 0; i < inputs.length; i += EMBEDDING_BATCH_SIZE) {
      const batch = inputs.slice(i, i + EMBEDDING_BATCH_SIZE)
      const payload: Record<string, unknown> = {
        model: settings.model,
        input: batch.map((item) => item.text),
      }
      if (typeof settings.dimensions === 'number' && Number.isFinite(settings.dimensions)) {
        payload.dimensions = settings.dimensions
      }

      logger.debug({
        model: settings.model,
        batchOffset: i,
        batchSize: batch.length,
      }, 'embedding batch request')

      const result = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(payload),
      })

      if (!result.ok) {
        const text = await result.text().catch(() => '')
        logger.error({
          model: settings.model,
          status: result.status,
          statusText: result.statusText,
          responsePreview: text.slice(0, 500),
        }, 'embedding request failed')
        throw new Error(`EMBEDDING_REQUEST_FAILED: ${result.status} ${text || result.statusText}`)
      }

      const json = await result.json() as {
        data?: Array<{ embedding?: number[] }>
      }

      const data = Array.isArray(json.data) ? json.data : []
      if (data.length !== batch.length) {
        throw new Error('EMBEDDING_RESPONSE_INVALID: item count mismatch')
      }

      let dimensions: number | null = null
      for (let index = 0; index < data.length; index += 1) {
        const vector = data[index]?.embedding
        if (!Array.isArray(vector) || vector.some((value) => typeof value !== 'number')) {
          throw new Error('EMBEDDING_RESPONSE_INVALID: embedding vector missing')
        }
        if (dimensions === null) {
          dimensions = vector.length
        } else if (dimensions !== vector.length) {
          throw new Error('EMBEDDING_RESPONSE_INVALID: dimension mismatch')
        }
        responses.push({ id: batch[index].id, vector })
      }

      logger.debug({
        model: settings.model,
        batchOffset: i,
        batchSize: batch.length,
        outputDimensions: dimensions,
      }, 'embedding batch response parsed')
    }

    logger.info({
      model: settings.model,
      outputCount: responses.length,
    }, 'embedding request completed')
    return responses
  }
}
