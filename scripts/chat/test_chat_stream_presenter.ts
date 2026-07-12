import assert from 'node:assert/strict'
import type {
  ArtifactRef,
  ChatMessage,
  ChatMessagePart,
  ChatMessageToolPart,
  ChatStreamMutation,
  ChatToolApproval,
  PiAgentMessageSnapshot,
  PiAgentStreamEvent,
} from '../../src/shared/ipc'
import { ChatApprovalCoordinator } from '../../src/main/services/chat/ChatApprovalCoordinator'
import type { ChatDebugLogService } from '../../src/main/services/chat/ChatDebugLogService'
import type { ChatMessageService } from '../../src/main/services/chat/ChatMessageService'
import type { ChatOperationService } from '../../src/main/services/chat/ChatOperationService'
import { ChatStreamPresenter } from '../../src/main/services/chat/ChatStreamPresenter'
import type { ActiveChatStream } from '../../src/main/services/chat/ChatStreamTypes'

function pipelinePart(): ChatMessagePart {
  return { type: 'pipeline', mode: 'default', wikiWriteback: true }
}

function textPart(partId: string, text: string): ChatMessagePart {
  return { type: 'text', partId, text }
}

function toolPart(
  status: ChatMessageToolPart['status'],
  output?: string,
  approval?: ChatToolApproval,
): ChatMessageToolPart {
  return {
    type: 'tool',
    approval,
    input: '{"query":"doiy"}',
    output,
    status,
    toolCallId: 'call-1',
    toolName: 'search',
  }
}

function approval(status: ChatToolApproval['status']): ChatToolApproval {
  return {
    approvalId: 'approval-call-1',
    reason: 'needs review',
    riskLevel: 'review',
    status,
    toolCallId: 'call-1',
    toolName: 'search',
  }
}

function artifactRef(): ArtifactRef {
  return {
    fileSize: 12,
    id: 'artifact-1',
    kind: 'markdown',
    mimeType: 'text/markdown',
    path: '/tmp/result.md',
    title: 'result.md',
    updatedAt: 1,
  }
}

function assistantMessage(parts: ChatMessagePart[]): ChatMessage {
  return {
    createdAt: 1,
    id: 'assistant-1',
    parts,
    role: 'assistant',
    sessionId: 'session-1',
    status: 'streaming',
    updatedAt: 1,
  }
}

function partTypes(parts: ChatMessagePart[]): string[] {
  return parts.map((part) => part.type)
}

type PresenterHarness = {
  active: ActiveChatStream
  debugLogService: ChatDebugLogService
  getMessage: () => ChatMessage
  presenter: ChatStreamPresenter
}

function createPresenterHarness(initialParts: ChatMessagePart[] = [
  pipelinePart(),
  textPart('text-1', ''),
]): PresenterHarness {
  let message = assistantMessage(initialParts)
  let updatedAt = message.updatedAt

  const messageService = {
    getMessage(messageId: string): ChatMessage | null {
      return message.id === messageId ? message : null
    },
    updateMessageParts(messageId: string, parts: ChatMessagePart[], status = message.status): ChatMessage | null {
      if (message.id !== messageId) return null
      updatedAt += 1
      message = {
        ...message,
        parts,
        status,
        updatedAt,
      }
      return message
    },
  } as unknown as ChatMessageService

  const debugLogService = {
    append: () => undefined,
  } as unknown as ChatDebugLogService

  const active: ActiveChatStream = {
    activeToolNames: new Set(['search']),
    agentTranscript: [],
    approvalOperationIds: new Map(),
    approvedToolApprovalKeys: new Set(),
    assistantParts: initialParts,
    blockedToolCallReasons: new Map(),
    cancelled: false,
    controller: new AbortController(),
    debugLogPath: '/tmp/chat-stream-presenter.log',
    messageId: message.id,
    mode: 'default',
    model: 'test-model',
    operationId: 'operation-1',
    runId: 'run-1',
    seq: 0,
    sessionId: message.sessionId,
    streamId: 'stream-1',
    toolOperationIds: new Map(),
    turnId: 'turn-1',
    userMessageId: 'user-1',
  }

  return {
    active,
    debugLogService,
    getMessage: () => message,
    presenter: new ChatStreamPresenter(messageService, debugLogService),
  }
}

function textDelta(delta: string): PiAgentStreamEvent {
  return {
    assistantMessageEvent: { type: 'text_delta', delta },
    message: { role: 'assistant' },
    type: 'message_update',
  }
}

function messageEnd(content: unknown[], stopReason = 'stop'): PiAgentStreamEvent {
  return {
    message: {
      content,
      role: 'assistant',
      stopReason,
    } satisfies PiAgentMessageSnapshot,
    type: 'message_end',
  }
}

function mutationTypes(mutations: ChatStreamMutation[]): string[] {
  return mutations.map((mutation) => mutation.type)
}

{
  const { active, getMessage, presenter } = createPresenterHarness()

  let mutations = presenter.handlePiEvent(active, textDelta('before '))
  assert.deepEqual(mutations, [{
    type: 'assistant-text-delta',
    delta: 'before ',
    partId: 'text-1',
    partType: 'text',
  }])
  assert.equal(active.assistantParts[1]?.type === 'text' ? active.assistantParts[1].text : null, 'before ')

  mutations = presenter.handlePiEvent(active, {
    args: { query: 'doiy' },
    toolCallId: 'call-1',
    toolName: 'search',
    type: 'tool_execution_start',
  })
  assert.deepEqual(mutationTypes(mutations), ['tool-upsert'])
  assert.deepEqual(partTypes(active.assistantParts), ['pipeline', 'text', 'tool'])
  assert.deepEqual(partTypes(getMessage().parts), ['pipeline', 'text', 'tool'])

  mutations = presenter.handlePiEvent(active, textDelta('after'))
  assert.deepEqual(mutations, [{
    type: 'assistant-text-delta',
    delta: 'after',
    partId: 'text-2',
    partType: 'text',
  }])
  assert.deepEqual(partTypes(active.assistantParts), ['pipeline', 'text', 'tool', 'text'])
  assert.equal(active.assistantParts[3]?.type === 'text' ? active.assistantParts[3].partId : null, 'text-2')
}

{
  const initialParts: ChatMessagePart[] = [
    pipelinePart(),
    textPart('text-1', 'before '),
    toolPart('done', 'ok'),
    textPart('text-2', 'after'),
  ]
  const { active, getMessage, presenter } = createPresenterHarness(initialParts)
  const mutations = presenter.handlePiEvent(active, messageEnd([
    { type: 'text', text: 'before after' },
  ]))

  assert.deepEqual(mutations, [])
  assert.equal(active.assistantParts, initialParts)
  assert.equal(getMessage().parts, initialParts)
  assert.equal(active.lastAssistantStopReason, 'stop')
}

{
  const initialParts: ChatMessagePart[] = [
    pipelinePart(),
    textPart('text-1', ''),
    toolPart('done', 'ok'),
  ]
  const { active, getMessage, presenter } = createPresenterHarness(initialParts)
  const mutations = presenter.handlePiEvent(active, messageEnd([
    { type: 'text', text: 'final answer' },
  ]))

  assert.deepEqual(mutationTypes(mutations), ['assistant-content-snapshot'])
  assert.deepEqual(partTypes(active.assistantParts), ['pipeline', 'tool', 'text'])
  assert.deepEqual(partTypes(getMessage().parts), ['pipeline', 'tool', 'text'])
  assert.deepEqual(active.assistantParts[2], textPart('text-1', 'final answer'))
}

{
  const { active, presenter } = createPresenterHarness()
  const artifact = artifactRef()

  presenter.handlePiEvent(active, {
    args: { query: 'doiy' },
    toolCallId: 'call-1',
    toolName: 'search',
    type: 'tool_execution_start',
  })
  const mutations = presenter.handlePiEvent(active, {
    isError: false,
    result: {
      artifacts: [artifact],
      content: [{ type: 'text', text: 'done' }],
    },
    toolCallId: 'call-1',
    toolName: 'search',
    type: 'tool_execution_end',
  })

  assert.deepEqual(mutationTypes(mutations), ['tool-upsert', 'artifacts-append'])
  const tool = active.assistantParts.find((part): part is ChatMessageToolPart => part.type === 'tool')
  assert.equal(tool?.status, 'done')
  assert.equal(tool?.output, 'done')
  assert.equal(active.assistantParts.at(-1)?.type, 'artifact')
  assert.deepEqual(active.assistantParts.at(-1), { type: 'artifact', artifact })
}

{
  const pendingApproval = approval('pending')
  const { active, debugLogService, presenter } = createPresenterHarness([
    pipelinePart(),
    toolPart('running', undefined, pendingApproval),
  ])
  const emitted: Array<{ event: PiAgentStreamEvent; mutations: ChatStreamMutation[] }> = []
  const finishedOperations: Array<{ id?: string; status: string }> = []
  let resolvedDecision: { approved: boolean; remember?: boolean; reason?: string } | null = null

  active.paused = true
  active.pendingApproval = {
    approval: pendingApproval,
    resolve: (decision) => {
      resolvedDecision = decision
    },
  }
  active.approvalOperationIds.set(pendingApproval.approvalId, 'approval-operation-1')

  const operationService = {
    finishOperation(id: string | undefined, status: string): void {
      finishedOperations.push({ id, status })
    },
  } as unknown as ChatOperationService

  const coordinator = new ChatApprovalCoordinator(
    presenter,
    debugLogService,
    operationService,
    (_active, event, mutations) => {
      emitted.push({ event, mutations })
    },
  )

  const success = coordinator.respondToolApproval(new Map([[active.streamId, active]]), {
    approvalId: pendingApproval.approvalId,
    approved: true,
    remember: true,
    streamId: active.streamId,
    toolCallId: pendingApproval.toolCallId,
  })

  assert.equal(success, true)
  assert.deepEqual(finishedOperations, [{ id: 'approval-operation-1', status: 'succeeded' }])
  assert.equal(active.paused, false)
  assert.equal(active.pendingApproval, undefined)
  assert.deepEqual(resolvedDecision, { approved: true, remember: true, reason: undefined })
  assert.equal(emitted.length, 1)
  assert.equal(emitted[0]?.event.type, 'tool_approval_decided')
  assert.deepEqual(mutationTypes(emitted[0]?.mutations ?? []), ['tool-upsert'])
  const tool = active.assistantParts.find((part): part is ChatMessageToolPart => part.type === 'tool')
  assert.equal(tool?.approval?.status, 'approved')
  assert.equal(tool?.input, '{"query":"doiy"}')
  assert.equal(tool?.status, 'running')
}

{
  const pendingApproval = approval('pending')
  const { active, debugLogService, presenter } = createPresenterHarness([
    pipelinePart(),
    toolPart('running', undefined, pendingApproval),
  ])
  const emitted: Array<{ event: PiAgentStreamEvent; mutations: ChatStreamMutation[] }> = []
  let resolvedDecision: { approved: boolean; remember?: boolean; reason?: string } | null = null

  active.paused = true
  active.pendingApproval = {
    approval: pendingApproval,
    resolve: (decision) => {
      resolvedDecision = decision
    },
  }
  active.approvalOperationIds.set(pendingApproval.approvalId, 'approval-operation-2')

  const operationService = {
    finishOperation: () => undefined,
  } as unknown as ChatOperationService

  const coordinator = new ChatApprovalCoordinator(
    presenter,
    debugLogService,
    operationService,
    (_active, event, mutations) => {
      emitted.push({ event, mutations })
    },
  )

  const success = coordinator.respondToolApproval(new Map([[active.streamId, active]]), {
    approvalId: pendingApproval.approvalId,
    approved: false,
    reason: 'not now',
    streamId: active.streamId,
    toolCallId: pendingApproval.toolCallId,
  })

  assert.equal(success, true)
  assert.deepEqual(resolvedDecision, { approved: false, remember: false, reason: 'not now' })
  assert.equal(emitted[0]?.event.type, 'tool_approval_decided')
  assert.deepEqual(mutationTypes(emitted[0]?.mutations ?? []), ['tool-upsert'])
  const tool = active.assistantParts.find((part): part is ChatMessageToolPart => part.type === 'tool')
  assert.equal(tool?.approval?.status, 'rejected')
  assert.equal(tool?.output, 'not now')
  assert.equal(tool?.status, 'done')
}

console.log('chat stream presenter tests passed')
