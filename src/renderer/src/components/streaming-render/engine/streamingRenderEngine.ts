import type { ChatMessage, ChatMessagePart } from '@/shared/ipc'
import { createMarkdownRuntime, type MarkdownRuntime } from '../../markdown-runtime'
import { measureSync } from '../../markdown-runtime/telemetry'
import { getSink } from '../../chat/chat-markdown-telemetry'

type StreamPartKind = 'text' | 'thinking'

export type StreamPartKey = `${string}:${string}:${number}`

export type StreamingRenderCommand =
  | { type: 'append'; partKey: StreamPartKey; text: string }
  | { type: 'reset'; partKey: StreamPartKey; text?: string }
  | { type: 'complete'; partKey: StreamPartKey }
  | { type: 'reconcile'; partKey: StreamPartKey; text: string }
  | { type: 'dispose'; partKey: StreamPartKey }

function createStreamPartKey(sessionId: string, messageId: string, partIndex: number): StreamPartKey {
  return `${sessionId}:${messageId}:${partIndex}`
}

function nextDeltaPartIndex(message: ChatMessage | undefined, partType: StreamPartKind): number {
  if (!message) return 0

  const lastIndex = message.parts.length - 1
  const lastPart = message.parts[lastIndex]
  if (lastPart?.type === partType) return lastIndex

  return message.parts.length
}

function getPartText(part: ChatMessagePart): string | null {
  if (part.type !== 'text' && part.type !== 'thinking') return null
  return part.text
}

const DISPOSE_DELAY_MS = 3000

class PartRuntimeRegistry {
  private runtimes = new Map<StreamPartKey, MarkdownRuntime>()

  get(partKey: StreamPartKey): MarkdownRuntime {
    const existing = this.runtimes.get(partKey)
    if (existing) return existing

    const runtime = createMarkdownRuntime()
    this.runtimes.set(partKey, runtime)
    return runtime
  }

  dispose(partKey: StreamPartKey): void {
    this.runtimes.delete(partKey)
  }

  disposeMessage(sessionId: string, messageId: string): void {
    const prefix = `${sessionId}:${messageId}:`
    for (const key of this.runtimes.keys()) {
      if (key.startsWith(prefix)) {
        this.runtimes.delete(key)
      }
    }
  }
}

class StreamingRenderEngine {
  private registry = new PartRuntimeRegistry()
  private completedMessages = new Set<string>()
  private disposeTimers = new Map<string, ReturnType<typeof setTimeout>>()

  getRuntime(partKey: StreamPartKey): MarkdownRuntime {
    return this.registry.get(partKey)
  }

  /**
   * Resolve the part key for a streaming delta. Uses the provided message
   * object directly instead of searching through an array, avoiding O(n)
   * scans on every flush chunk.
   */
  resolveDeltaPartKey(options: {
    sessionId: string
    messageId: string
    message: ChatMessage | undefined
    partType: StreamPartKind
  }): StreamPartKey {
    return createStreamPartKey(
      options.sessionId,
      options.messageId,
      nextDeltaPartIndex(options.message, options.partType),
    )
  }

  dispatch(command: StreamingRenderCommand): void {
    if (command.type === 'dispose') {
      this.registry.dispose(command.partKey)
      return
    }

    const runtime = this.registry.get(command.partKey)
    const { duration: runtimeMs } = measureSync('chat.markdown.runtime', () => {
      switch (command.type) {
        case 'append':
          runtime.dispatch({ type: 'append', text: command.text })
          break
        case 'reset':
          runtime.dispatch({ type: 'reset', text: command.text })
          break
        case 'complete':
          runtime.dispatch({ type: 'complete' })
          break
        case 'reconcile':
          runtime.dispatch({ type: 'reconcile', text: command.text })
          break
      }
    })

    const snapshot = runtime.getSnapshot()
    getSink()?.onRuntime?.({
      partKey: command.partKey,
      mode: snapshot.mode,
      deltaChars: command.type === 'append' ? command.text.length : snapshot.metrics.lastDeltaChars,
      rawLength: snapshot.metrics.rawLength,
      openBlockChars: snapshot.metrics.openBlockChars,
      sealedBlockCount: snapshot.metrics.sealedBlockCount,
      measures: {
        runtimeMs,
        parserMs: snapshot.metrics.lastParseMs,
      },
    })
  }

  resetMessage(sessionId: string, messageId: string): void {
    const messageKey = `${sessionId}:${messageId}`

    // Cancel any pending dispose timer for this message
    const existingTimer = this.disposeTimers.get(messageKey)
    if (existingTimer) {
      clearTimeout(existingTimer)
      this.disposeTimers.delete(messageKey)
    }

    this.completedMessages.delete(messageKey)
    this.registry.disposeMessage(sessionId, messageId)
  }

  /**
   * Reconcile all text/thinking parts to their final state.
   * Idempotent — repeated calls for the same message are no-ops.
   * Schedules deferred disposal of runtime objects since the UI
   * switches to FinalMarkdown after completion.
   */
  completeMessage(message: ChatMessage): void {
    const messageKey = `${message.sessionId}:${message.id}`

    if (this.completedMessages.has(messageKey)) return
    this.completedMessages.add(messageKey)

    message.parts.forEach((part, index) => {
      const text = getPartText(part)
      if (text === null) return

      const partKey = createStreamPartKey(message.sessionId, message.id, index)
      // reconcile sets mode to 'final' via full re-parse;
      // complete is a no-op when mode is already 'final' (parser guard)
      this.dispatch({ type: 'reconcile', partKey, text })
      this.dispatch({ type: 'complete', partKey })
    })

    // Schedule deferred cleanup — by this time the UI has switched
    // from StreamingMarkdown to FinalMarkdown, so the runtimes are
    // no longer referenced by any React subscription.
    this.disposeTimers.set(messageKey, setTimeout(() => {
      this.registry.disposeMessage(message.sessionId, message.id)
      this.completedMessages.delete(messageKey)
      this.disposeTimers.delete(messageKey)
    }, DISPOSE_DELAY_MS))
  }

  releaseMessage(message: ChatMessage, delayMs = DISPOSE_DELAY_MS): void {
    const messageKey = `${message.sessionId}:${message.id}`
    const existingTimer = this.disposeTimers.get(messageKey)
    if (existingTimer) {
      clearTimeout(existingTimer)
    }

    this.disposeTimers.set(messageKey, setTimeout(() => {
      this.registry.disposeMessage(message.sessionId, message.id)
      this.completedMessages.delete(messageKey)
      this.disposeTimers.delete(messageKey)
    }, delayMs))
  }
}

const streamingRenderEngine = new StreamingRenderEngine()

export {
  createStreamPartKey,
  streamingRenderEngine,
}
