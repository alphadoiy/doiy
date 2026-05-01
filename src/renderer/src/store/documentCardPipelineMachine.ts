import { createMachine, type SnapshotFrom } from 'xstate'
import type { DocumentIndexStatus, DocumentWikiStatus } from '@/shared/ipc'

export type DocumentCardPipelineEvent = {
  type: 'SYNC'
  index: DocumentIndexStatus | null | undefined
  wiki: DocumentWikiStatus | null | undefined
  uploadProcessing: boolean
}

export const documentCardPipelineMachine = createMachine({
  id: 'documentCardPipeline',
  types: {} as {
    events: DocumentCardPipelineEvent
  },
  type: 'parallel',
  states: {
    embedding: {
      initial: 'unknown',
      states: {
        unknown: {},
        uploadPending: {},
        pending: {},
        indexing: {},
        ready: {},
        failed: {},
        stale: {},
        skipped: {},
      },
      on: {
        SYNC: [
          {
            guard: ({ event }) => Boolean(event.uploadProcessing) && event.index == null,
            target: '.uploadPending',
          },
          {
            guard: ({ event }) => !event.uploadProcessing && event.index == null,
            target: '.unknown',
          },
          {
            guard: ({ event }) => event.index?.status === 'pending',
            target: '.pending',
          },
          {
            guard: ({ event }) => event.index?.status === 'indexing',
            target: '.indexing',
          },
          {
            guard: ({ event }) => event.index?.status === 'ready',
            target: '.ready',
          },
          {
            guard: ({ event }) => event.index?.status === 'failed',
            target: '.failed',
          },
          {
            guard: ({ event }) => event.index?.status === 'stale',
            target: '.stale',
          },
          {
            guard: ({ event }) => event.index?.status === 'skipped',
            target: '.skipped',
          },
          { target: '.unknown' },
        ],
      },
    },
    wiki: {
      initial: 'absent',
      states: {
        absent: {},
        compiling: {},
        succeeded: {},
        failed: {},
      },
      on: {
        SYNC: [
          {
            guard: ({ event }) => event.wiki == null,
            target: '.absent',
          },
          {
            guard: ({ event }) => event.wiki?.status === 'compiling',
            target: '.compiling',
          },
          {
            guard: ({ event }) => event.wiki?.status === 'succeeded',
            target: '.succeeded',
          },
          {
            guard: ({ event }) => event.wiki?.status === 'failed',
            target: '.failed',
          },
          { target: '.absent' },
        ],
      },
    },
  },
})

export type DocumentCardPipelineSnapshot = SnapshotFrom<typeof documentCardPipelineMachine>

export function selectDocumentPipelineIsBusy(snapshot: DocumentCardPipelineSnapshot): boolean {
  return (
    snapshot.matches({ embedding: 'uploadPending' }) ||
    snapshot.matches({ embedding: 'pending' }) ||
    snapshot.matches({ embedding: 'indexing' }) ||
    snapshot.matches({ wiki: 'compiling' })
  )
}
