import type { AssistantMessage as PiAssistantMessage, Message, UserMessage as PiUserMessage, Model } from '@earendil-works/pi-ai'
import { type AfterToolCallResult, type AgentEvent, type AgentMessage, type AgentTool, AgentHarness, InMemorySessionRepo } from '@earendil-works/pi-agent-core'
import { NodeExecutionEnv } from '@earendil-works/pi-agent-core/node'
import type { PiAgentMessageSnapshot, PiAgentStreamEvent, PiToolApprovalRequest } from '@/shared/ipc'
import { asRecord } from '@/shared/textPreview'
import { isAgentEvent } from './agentHarnessEvents'
import type { AgentTranscriptStore } from './AgentTranscriptStore'
import { evaluateToolApproval, getToolApprovalCacheKey } from './toolApprovalPolicy'
import { createDefaultToolRegistry } from './tools'

export interface DoiyAgentSeedMessage {
  content: string
  role: 'user' | 'assistant'
}

export interface DoiyAgentHarnessRunInput {
  abortSignal?: AbortSignal
  apiKey?: string
  cwd?: string
  model: Model<any>
  prompt: string
  runId: string
  seedMessages?: DoiyAgentSeedMessage[]
  systemPrompt: string
  thinkingLevel?: 'off' | 'low' | 'medium' | 'high'
  tools: AgentTool[]
  transcriptStore?: AgentTranscriptStore
  onApprovalRequired?: (
    request: PiToolApprovalRequest,
  ) => Promise<{ approved: boolean; reason?: string }>
  onPiEvent?: (event: PiAgentStreamEvent) => void
}

export interface DoiyAgentHarnessRunResult {
  finalText: string
  fullText: string
  hasToolEvent: boolean
  messages: AgentMessage[]
  terminalErrorMessage: string | null
}

function shellResultFailure(details: unknown): string | null {
  const record = asRecord(details)
  if (!record) return null
  if (record.failed === true || record.ok === false) {
    return typeof record.errorSummary === 'string' && record.errorSummary.trim()
      ? record.errorSummary.trim()
      : 'shell command failed'
  }
  const status = typeof record.status === 'string' ? record.status : ''
  const exitCode = typeof record.exitCode === 'number' ? record.exitCode : null
  if (status === 'failed' || status === 'terminated' || (exitCode !== null && exitCode !== 0)) {
    const stderr = typeof record.stderr === 'string' ? record.stderr.trim() : ''
    return [
      status === 'failed' ? 'process failed to start or crashed' : null,
      status === 'terminated' ? 'process terminated' : null,
      exitCode !== null && exitCode !== 0 ? `exit code ${exitCode}` : null,
      stderr ? stderr.split(/\r?\n/).slice(-4).join('\n') : null,
    ].filter(Boolean).join('\n')
  }
  return null
}

function shellFailureAfterToolCall(toolName: string, result: unknown): AfterToolCallResult | undefined {
  if (toolName !== 'shell' && toolName !== 'skill_action_run') return undefined
  const toolResult = asRecord(result)
  const details = toolResult?.details
  const errorSummary = shellResultFailure(details)
  if (!errorSummary) return undefined
  const detailsRecord = asRecord(details)
  const patchedDetails = detailsRecord
    ? { ...detailsRecord, ok: false, failed: true, errorSummary }
    : { ok: false, failed: true, errorSummary }
  return {
    details: patchedDetails,
    isError: true,
    content: [{ type: 'text', text: JSON.stringify(patchedDetails) }],
  }
}

function toPiMessageSnapshot(message: AgentMessage): PiAgentMessageSnapshot {
  return message as unknown as PiAgentMessageSnapshot
}

function toPiMessageSnapshots(messages: AgentMessage[]): PiAgentMessageSnapshot[] {
  return messages.map(toPiMessageSnapshot)
}

export function toPiAgentStreamEvent(event: AgentEvent): PiAgentStreamEvent {
  switch (event.type) {
    case 'agent_start':
      return { type: 'agent_start' }
    case 'agent_end':
      return { type: 'agent_end', messages: toPiMessageSnapshots(event.messages) }
    case 'turn_start':
      return { type: 'turn_start' }
    case 'turn_end':
      return { type: 'turn_end', message: toPiMessageSnapshot(event.message), toolResults: toPiMessageSnapshots(event.toolResults) }
    case 'message_start':
      return { type: 'message_start', message: toPiMessageSnapshot(event.message) }
    case 'message_update':
      return {
        type: 'message_update',
        assistantMessageEvent: event.assistantMessageEvent as unknown as { type: string; [key: string]: unknown },
        message: toPiMessageSnapshot(event.message),
      }
    case 'message_end':
      return { type: 'message_end', message: toPiMessageSnapshot(event.message) }
    case 'tool_execution_start':
      return { type: 'tool_execution_start', args: event.args, toolCallId: event.toolCallId, toolName: event.toolName }
    case 'tool_execution_update':
      return {
        type: 'tool_execution_update',
        args: event.args,
        partialResult: event.partialResult,
        toolCallId: event.toolCallId,
        toolName: event.toolName,
      }
    case 'tool_execution_end':
      return {
        type: 'tool_execution_end',
        isError: event.isError,
        result: event.result,
        toolCallId: event.toolCallId,
        toolName: event.toolName,
      }
  }
}

function toPiMessages(seedMessages: DoiyAgentSeedMessage[], model: Model<any>): Message[] {
  const messages: Message[] = []
  let syntheticTimestamp = Date.now()
  for (const message of seedMessages) {
    if (message.role === 'user') {
      messages.push({ role: 'user', content: message.content, timestamp: syntheticTimestamp++ } satisfies PiUserMessage)
    } else {
      messages.push({
        role: 'assistant',
        content: [{ type: 'text', text: message.content }],
        api: model.api,
        provider: model.provider,
        model: model.id,
        usage: {
          input: 0,
          output: 0,
          cacheRead: 0,
          cacheWrite: 0,
          totalTokens: 0,
          cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
        },
        stopReason: 'stop',
        timestamp: syntheticTimestamp++,
      } satisfies PiAssistantMessage)
    }
  }
  return messages
}

export class DoiyAgentHarnessRunner {
  async run(input: DoiyAgentHarnessRunInput): Promise<DoiyAgentHarnessRunResult> {
    const toolNames = input.tools.map((tool) => tool.name)
    const registry = createDefaultToolRegistry()
    const approvedToolApprovalKeys = new Set<string>()
    const sessionRepo = new InMemorySessionRepo()
    const harnessSession = await sessionRepo.create({ id: input.runId })
    for (const message of toPiMessages(input.seedMessages ?? [], input.model)) {
      await harnessSession.appendMessage(message)
    }
    const harness = new AgentHarness({
      activeToolNames: toolNames,
      env: new NodeExecutionEnv({ cwd: input.cwd ?? process.cwd() }),
      getApiKeyAndHeaders: async () => (input.apiKey ? { apiKey: input.apiKey } : undefined),
      model: input.model,
      session: harnessSession,
      systemPrompt: input.systemPrompt,
      thinkingLevel: input.thinkingLevel ?? 'off',
      tools: input.tools,
    })

    let fullText = ''
    let finalText = ''
    let terminalErrorMessage: string | null = null
    let hasToolEvent = false
    let finalMessages: AgentMessage[] = []

    const unsubscribeToolCall = harness.on('tool_call', async (event) => {
      const manifest = registry.get(event.toolName)
      if (!manifest) return undefined
      const approvalDecision = evaluateToolApproval(manifest, event.input, approvedToolApprovalKeys)
      if (approvalDecision.action === 'allow') return undefined
      if (!input.onApprovalRequired) {
        throw new Error('AGENT_REQUIRES_APPROVAL: This query requested a tool that requires user approval.')
      }
      const requestApproval: PiToolApprovalRequest = {
        approvalId: `approval-${event.toolCallId}`,
        kind: 'tool-call',
        reason: approvalDecision.reason,
        riskLevel: manifest.riskLevel,
        args: event.input,
        toolCallId: event.toolCallId,
        toolName: event.toolName,
      }
      const decision = await input.onApprovalRequired(requestApproval)
      if (decision.approved) {
        const cacheKey = getToolApprovalCacheKey(manifest, event.input)
        if (cacheKey) approvedToolApprovalKeys.add(cacheKey)
        return undefined
      }
      return {
        block: true,
        reason: decision.reason?.trim() || 'User rejected this tool call.',
      }
    })
    const unsubscribeToolResult = harness.on('tool_result', async (event) => {
      const patch = shellFailureAfterToolCall(event.toolName, {
        content: event.content,
        details: event.details,
        isError: event.isError,
      })
      return patch
        ? {
            content: patch.content,
            details: patch.details,
            isError: patch.isError,
            terminate: patch.terminate,
          }
        : undefined
    })

    const handleAgentEvent = (event: AgentEvent): void => {
      switch (event.type) {
        case 'agent_end':
          finalMessages = event.messages
          break
        case 'message_update': {
          const streamEvent = event.assistantMessageEvent
          if (streamEvent.type === 'text_delta') {
            fullText += streamEvent.delta
          } else if (
            streamEvent.type === 'toolcall_start'
            || streamEvent.type === 'toolcall_delta'
            || streamEvent.type === 'toolcall_end'
          ) {
            hasToolEvent = true
          }
          break
        }
        case 'message_end': {
          if (event.message.role !== 'assistant') break
          const content = Array.isArray(event.message.content)
            ? event.message.content
                .filter((part): part is { type: 'text'; text: string } =>
                  Boolean(asRecord(part) && asRecord(part)?.type === 'text' && typeof asRecord(part)?.text === 'string'),
                )
                .map((part) => part.text)
                .join('')
            : ''
          finalText = content.trim() || finalText
          if (event.message.errorMessage) {
            terminalErrorMessage = event.message.errorMessage
          }
          break
        }
        case 'tool_execution_start':
        case 'tool_execution_update':
        case 'tool_execution_end':
          hasToolEvent = true
          break
        default:
          break
      }
    }

    const unsubscribe = harness.subscribe((event) => {
      if (!isAgentEvent(event)) return
      input.onPiEvent?.(toPiAgentStreamEvent(event))
      void input.transcriptStore?.appendEvent?.({ event, runId: input.runId })
      handleAgentEvent(event)
    })
    const abortHandler = () => { void harness.abort() }
    input.abortSignal?.addEventListener('abort', abortHandler, { once: true })
    try {
      await harness.prompt(input.prompt)
      await harness.waitForIdle()
    } finally {
      input.abortSignal?.removeEventListener('abort', abortHandler)
      unsubscribe()
      unsubscribeToolCall()
      unsubscribeToolResult()
    }

    await input.transcriptStore?.saveMessages?.({ messages: finalMessages, runId: input.runId })

    return {
      finalText,
      fullText,
      hasToolEvent,
      messages: finalMessages,
      terminalErrorMessage,
    }
  }
}
