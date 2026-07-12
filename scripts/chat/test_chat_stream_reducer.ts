import assert from 'node:assert/strict'
import type { ChatMessagePart, ChatMessageToolPart, ChatToolApproval } from '../../src/shared/ipc'
import { TOOL_RESULT_THINKING_PLACEHOLDER } from '../../src/shared/chatThinking'
import {
  chatStreamMutationToPartsMutation,
  createAssistantTextDeltaMutation,
  reduceChatMessageParts,
} from '../../src/shared/chatStreamReducer'

function textDelta(parts: ChatMessagePart[], delta: string): ReturnType<typeof reduceChatMessageParts> {
  const mutation = createAssistantTextDeltaMutation(parts, { partType: 'text', delta })
  return reduceChatMessageParts(parts, {
    type: 'assistant-text-delta',
    delta: mutation,
  })
}

function thinkingDelta(parts: ChatMessagePart[], delta: string): ReturnType<typeof reduceChatMessageParts> {
  const mutation = createAssistantTextDeltaMutation(parts, { partType: 'thinking', delta })
  return reduceChatMessageParts(parts, {
    type: 'assistant-text-delta',
    delta: mutation,
  })
}

function toolPart(toolCallId: string, status: ChatMessageToolPart['status'], output?: string): ChatMessageToolPart {
  return {
    type: 'tool',
    input: '{"query":"doiy"}',
    output,
    status,
    toolCallId,
    toolName: 'search',
  }
}

function partTypes(parts: ChatMessagePart[]): string[] {
  return parts.map((part) => part.type)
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

{
  const initial: ChatMessagePart[] = [
    { type: 'pipeline', mode: 'default', wikiWriteback: true },
    { type: 'text', partId: 'text-1', text: '' },
  ]
  const reduction = textDelta(initial, 'hello')

  assert.equal(reduction.targetPartId, 'text-1')
  assert.deepEqual(reduction.parts, [
    { type: 'pipeline', mode: 'default', wikiWriteback: true },
    { type: 'text', partId: 'text-1', text: 'hello' },
  ])
}

{
  let parts: ChatMessagePart[] = [
    { type: 'pipeline', mode: 'default', wikiWriteback: true },
    { type: 'text', partId: 'text-1', text: '' },
  ]

  const thinking = thinkingDelta(parts, 'checking')
  assert.equal(thinking.targetPartId, 'thinking-1')
  parts = thinking.parts
  parts = reduceChatMessageParts(parts, {
    type: 'tool-upsert',
    toolPart: toolPart('call-1', 'running'),
  }).parts
  const answer = textDelta(parts, 'answer')
  parts = answer.parts

  assert.equal(answer.targetPartId, 'text-1')
  assert.deepEqual(partTypes(parts), ['pipeline', 'thinking', 'tool', 'text'])
  assert.equal(parts[1]?.type === 'thinking' ? parts[1].partId : null, 'thinking-1')
  assert.equal(parts[3]?.type === 'text' ? parts[3].partId : null, 'text-1')
}

{
  assert.throws(() => {
    reduceChatMessageParts([{ type: 'text', partId: 'text-1', text: 'before ' }], {
      type: 'assistant-text-delta',
      delta: { partId: 'text-2', partType: 'text', delta: 'after' },
    })
  }, /expected text-1, received text-2/)
}

{
  let parts: ChatMessagePart[] = [{ type: 'text', partId: 'text-1', text: 'before ' }]

  parts = reduceChatMessageParts(parts, {
    type: 'tool-upsert',
    toolPart: toolPart('call-1', 'running'),
  }).parts
  parts = textDelta(parts, 'after').parts
  parts = reduceChatMessageParts(parts, {
    type: 'tool-upsert',
    toolPart: toolPart('call-1', 'done', 'done'),
  }).parts

  assert.deepEqual(partTypes(parts), ['text', 'tool', 'text'])
  assert.equal(parts[0]?.type === 'text' ? parts[0].partId : null, 'text-1')
  assert.equal((parts[1] as ChatMessageToolPart).status, 'done')
  assert.equal((parts[1] as ChatMessageToolPart).output, 'done')
  assert.equal(parts[2]?.type === 'text' ? parts[2].partId : null, 'text-2')
}

{
  const streamed: ChatMessagePart[] = [
    { type: 'pipeline', mode: 'default', wikiWriteback: true },
    { type: 'text', partId: 'text-1', text: 'before' },
    toolPart('call-1', 'done', 'ok'),
    { type: 'text', partId: 'text-2', text: 'after' },
  ]
  const reduction = reduceChatMessageParts(streamed, {
    type: 'assistant-content-snapshot',
    contentParts: [{ type: 'text', partId: 'text-1', text: 'beforeafter' }],
  })

  assert.equal(reduction.changed, false)
  assert.equal(reduction.parts, streamed)
  assert.deepEqual(partTypes(reduction.parts), ['pipeline', 'text', 'tool', 'text'])
}

{
  const streamed: ChatMessagePart[] = [
    { type: 'pipeline', mode: 'default', wikiWriteback: true },
    { type: 'thinking', partId: 'thinking-1', text: 'thinking' },
    toolPart('call-1', 'done', 'ok'),
  ]
  const reduction = reduceChatMessageParts(streamed, {
    type: 'assistant-content-snapshot',
    contentParts: [
      { type: 'thinking', partId: 'thinking-1', text: 'thinking' },
      { type: 'text', partId: 'text-1', text: 'final answer' },
    ],
  })

  assert.equal(reduction.changed, true)
  assert.deepEqual(partTypes(reduction.parts), ['pipeline', 'thinking', 'tool', 'text'])
  assert.deepEqual(reduction.parts[3], { type: 'text', partId: 'text-1', text: 'final answer' })
}

{
  const streamed: ChatMessagePart[] = [
    { type: 'pipeline', mode: 'default', wikiWriteback: true },
    { type: 'text', partId: 'text-1', text: '' },
    toolPart('call-1', 'done', 'ok'),
  ]
  const reduction = reduceChatMessageParts(streamed, {
    type: 'assistant-content-snapshot',
    contentParts: [{ type: 'text', partId: 'text-1', text: 'final answer' }],
  })

  assert.equal(reduction.changed, true)
  assert.deepEqual(partTypes(reduction.parts), ['pipeline', 'tool', 'text'])
  assert.deepEqual(reduction.parts[2], { type: 'text', partId: 'text-1', text: 'final answer' })
}

{
  const streamed: ChatMessagePart[] = [
    { type: 'thinking', partId: 'thinking-1', text: 'thinking' },
    toolPart('call-1', 'done', 'ok'),
  ]
  const reduction = reduceChatMessageParts(streamed, {
    type: 'assistant-content-snapshot',
    contentParts: [{ type: 'thinking', partId: 'thinking-1', text: 'thinking' }],
  })

  assert.equal(reduction.changed, false)
  assert.deepEqual(partTypes(reduction.parts), ['thinking', 'tool'])
}

{
  const parts: ChatMessagePart[] = [
    { type: 'thinking', partId: 'thinking-1', text: TOOL_RESULT_THINKING_PLACEHOLDER },
    { type: 'tool', toolCallId: 'call-1', toolName: 'search', status: 'done' },
  ]
  const reduction = reduceChatMessageParts(parts, { type: 'strip-transient-parts' })

  assert.equal(reduction.changed, true)
  assert.deepEqual(partTypes(reduction.parts), ['tool'])
}

{
  let parts: ChatMessagePart[] = [{ type: 'text', partId: 'text-1', text: 'answer' }]
  parts = reduceChatMessageParts(parts, {
    type: 'artifacts-append',
    artifacts: [{
      fileSize: 12,
      id: 'artifact-1',
      kind: 'markdown',
      mimeType: 'text/markdown',
      path: '/tmp/a.md',
      title: 'a.md',
      updatedAt: 1,
    }],
  }).parts
  parts = reduceChatMessageParts(parts, {
    type: 'citations-replace',
    citations: [{ type: 'citation', title: 'source', documentId: 'doc-1' }],
  }).parts

  assert.deepEqual(partTypes(parts), ['text', 'artifact', 'citation'])
  assert.equal(parts[0]?.type === 'text' ? parts[0].partId : null, 'text-1')
}

{
  let parts: ChatMessagePart[] = [
    { type: 'pipeline', mode: 'default', wikiWriteback: true },
    { type: 'text', partId: 'text-1', text: '' },
  ]
  parts = reduceChatMessageParts(
    parts,
    chatStreamMutationToPartsMutation({
      type: 'assistant-text-delta',
      partId: 'text-1',
      partType: 'text',
      delta: 'hello',
    }),
  ).parts
  parts = reduceChatMessageParts(
    parts,
    chatStreamMutationToPartsMutation({
      type: 'tool-upsert',
      toolPart: toolPart('call-1', 'running'),
    }),
  ).parts

  assert.deepEqual(partTypes(parts), ['pipeline', 'text', 'tool'])
  assert.equal(parts[1]?.type === 'text' ? parts[1].text : null, 'hello')
}

{
  let parts: ChatMessagePart[] = []
  parts = reduceChatMessageParts(
    parts,
    chatStreamMutationToPartsMutation({
      type: 'tool-upsert',
      toolPart: {
        ...toolPart('call-1', 'running'),
        approval: approval('pending'),
      },
    }),
  ).parts
  parts = reduceChatMessageParts(
    parts,
    chatStreamMutationToPartsMutation({
      type: 'tool-upsert',
      toolPart: {
        type: 'tool',
        approval: approval('approved'),
        status: 'running',
        toolCallId: 'call-1',
        toolName: 'search',
      },
    }),
  ).parts
  parts = reduceChatMessageParts(
    parts,
    chatStreamMutationToPartsMutation({
      type: 'tool-upsert',
      toolPart: toolPart('call-1', 'done', 'ok'),
    }),
  ).parts

  const tool = parts[0] as ChatMessageToolPart
  assert.equal(tool.status, 'done')
  assert.equal(tool.output, 'ok')
  assert.equal(tool.approval?.status, 'approved')
}

{
  let parts: ChatMessagePart[] = []
  parts = reduceChatMessageParts(
    parts,
    chatStreamMutationToPartsMutation({
      type: 'tool-upsert',
      toolPart: {
        ...toolPart('call-1', 'running'),
        approval: approval('pending'),
      },
    }),
  ).parts
  parts = reduceChatMessageParts(
    parts,
    chatStreamMutationToPartsMutation({
      type: 'tool-upsert',
      toolPart: {
        type: 'tool',
        approval: approval('rejected'),
        output: 'denied',
        status: 'done',
        toolCallId: 'call-1',
        toolName: 'search',
      },
    }),
  ).parts

  const tool = parts[0] as ChatMessageToolPart
  assert.equal(tool.status, 'done')
  assert.equal(tool.output, 'denied')
  assert.equal(tool.approval?.status, 'rejected')
}

console.log('chat stream reducer tests passed')
