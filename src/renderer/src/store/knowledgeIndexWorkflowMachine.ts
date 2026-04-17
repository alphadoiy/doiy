import { assign, createMachine } from 'xstate'
import type { DocumentIndexStatus, DocumentIndexStatusChangedPayload } from '@/shared/ipc'
import { useKnowledgeDataStore } from './useKnowledgeDataStore'

interface KnowledgeIndexWorkflowContext {
  currentFolderId: string | null
  visibleDocumentIds: string[]
}

type KnowledgeIndexWorkflowEvent =
  | {
      type: 'CONTEXT_CHANGED'
      currentFolderId: string | null
      visibleDocumentIds: string[]
    }
  | {
      type: 'INDEX_STATUS_PUSH'
      payload: DocumentIndexStatusChangedPayload
    }

function upsertDocumentIndexStatus(documentId: string, status: DocumentIndexStatus): void {
  useKnowledgeDataStore.setState((state) => ({
    documentIndexStatusMap: {
      ...state.documentIndexStatusMap,
      [documentId]: status,
    },
  }))
}

export const knowledgeIndexWorkflowMachine = createMachine({
  id: 'knowledgeIndexWorkflow',
  types: {} as {
    context: KnowledgeIndexWorkflowContext
    events: KnowledgeIndexWorkflowEvent
  },
  context: {
    currentFolderId: null,
    visibleDocumentIds: [],
  },
  initial: 'active',
  states: {
    active: {
      on: {
        CONTEXT_CHANGED: {
          actions: assign({
            currentFolderId: ({ event }) => event.currentFolderId,
            visibleDocumentIds: ({ event }) => event.visibleDocumentIds,
          }),
        },
        INDEX_STATUS_PUSH: {
          actions: [
            ({ context, event }) => {
              const {
                payload: { documentId, folderId, status },
              } = event

              const visibleSet = new Set(context.visibleDocumentIds)
              if (!visibleSet.has(documentId)) return
              if (context.currentFolderId && folderId && folderId !== context.currentFolderId) return

              upsertDocumentIndexStatus(documentId, status)
            },
          ],
        },
      },
    },
  },
})
