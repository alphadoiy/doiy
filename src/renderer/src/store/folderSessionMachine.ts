import { assign, createMachine, fromCallback, fromPromise } from "xstate";
import type { DocumentPipelineChangedPayload, DocumentsResult, FolderListResult, WikiFileListResult, DocumentListResult } from "@/shared/ipc";

export interface FolderSessionInput {
  bootLoad: () => Promise<{
    folders: FolderListResult;
    currentFolderId: string | null;
    history: { folderId: string }[];
    historyIndex: number;
    isWikiFolder: boolean;
    documents: DocumentListResult | null;
    wikiFiles: WikiFileListResult | null;
  }>;
  navigateTo: (folderId: string, direction: "push" | "replace") => Promise<void>;
  goBack: () => Promise<void>;
  goForward: () => Promise<void>;
  uploadDocuments: () => Promise<DocumentsResult>;
  uploadFromPaths: (filePaths: string[]) => Promise<DocumentsResult>;
  subscribePipeline: (callback: (payload: DocumentPipelineChangedPayload) => void) => () => void;
  applyPipelinePush: (payload: DocumentPipelineChangedPayload) => void;
  markPendingUploads: (documentIds: string[]) => void;
  consumePendingUpload: (documentId: string) => void;
  shouldTrackPending: (documentId: string) => boolean;
}

interface FolderSessionContext {
  pendingDocumentIds: Set<string>;
}

export type FolderSessionEvent =
  | { type: "BOOT" }
  | { type: "NAVIGATE"; folderId: string; direction?: "push" | "replace" }
  | { type: "GO_BACK" }
  | { type: "GO_FORWARD" }
  | { type: "START_UPLOAD" }
  | { type: "START_UPLOAD_FROM_PATHS"; filePaths: string[] }
  | { type: "PIPELINE_PUSH"; payload: DocumentPipelineChangedPayload };

export function createFolderSessionMachine(input: FolderSessionInput) {
  return createMachine(
    {
      id: "folderSession",
      types: {} as {
        context: FolderSessionContext;
        events: FolderSessionEvent;
      },
      context: {
        pendingDocumentIds: new Set<string>(),
      },
      initial: "uninitialized",
      states: {
        uninitialized: {
          on: {
            BOOT: "booting",
          },
        },
        booting: {
          invoke: {
            src: fromPromise(async () => {
              await input.bootLoad();
            }),
            onDone: "ready",
            onError: "error",
          },
        },
        ready: {
          invoke: {
            src: fromCallback(({ sendBack }) => {
              const unsubscribe = input.subscribePipeline((payload) => {
                sendBack({ type: "PIPELINE_PUSH", payload });
              });
              return () => unsubscribe();
            }),
          },
          on: {
            NAVIGATE: "navigating",
            GO_BACK: "goingBack",
            GO_FORWARD: "goingForward",
            START_UPLOAD: "uploading",
            START_UPLOAD_FROM_PATHS: "uploadingFromPaths",
            PIPELINE_PUSH: {
              actions: [({ event }) => input.applyPipelinePush(event.payload)],
            },
          },
        },
        navigating: {
          invoke: {
            src: fromPromise(async ({ input: actorInput }: { input: { folderId: string; direction: "push" | "replace" } }) => {
              await input.navigateTo(actorInput.folderId, actorInput.direction);
            }),
            input: ({ event }) =>
              event.type === "NAVIGATE"
                ? { folderId: event.folderId, direction: event.direction ?? "push" }
                : { folderId: "", direction: "push" as const },
            onDone: "ready",
            onError: "error",
          },
        },
        goingBack: {
          invoke: {
            src: fromPromise(async () => {
              await input.goBack();
            }),
            onDone: "ready",
            onError: "error",
          },
        },
        goingForward: {
          invoke: {
            src: fromPromise(async () => {
              await input.goForward();
            }),
            onDone: "ready",
            onError: "error",
          },
        },
        uploading: {
          invoke: [
            {
              src: fromCallback(({ sendBack }) => {
                const unsubscribe = input.subscribePipeline((payload) => {
                  sendBack({ type: "PIPELINE_PUSH", payload });
                });
                return () => unsubscribe();
              }),
            },
            {
              src: fromPromise(async () => input.uploadDocuments()),
              onDone: {
                target: "uploadSettling",
                actions: [
                  assign({
                    pendingDocumentIds: ({ event }) =>
                      new Set(
                        (event.output.documents as Array<{ id: string }>)
                          .map((d) => d.id)
                          .filter((id) => input.shouldTrackPending(id)),
                      ),
                  }),
                  ({ event }) => {
                    const ids = (event.output.documents as Array<{ id: string }>)
                      .map((d) => d.id)
                      .filter((id) => input.shouldTrackPending(id));
                    input.markPendingUploads(ids);
                  },
                ],
              },
              onError: "ready",
            },
          ],
          on: {
            PIPELINE_PUSH: {
              actions: [({ event }) => input.applyPipelinePush(event.payload)],
            },
          },
        },
        uploadingFromPaths: {
          invoke: [
            {
              src: fromCallback(({ sendBack }) => {
                const unsubscribe = input.subscribePipeline((payload) => {
                  sendBack({ type: "PIPELINE_PUSH", payload });
                });
                return () => unsubscribe();
              }),
            },
            {
              src: fromPromise(async ({ input: actorInput }: { input: { filePaths: string[] } }) =>
                input.uploadFromPaths(actorInput.filePaths)),
              input: ({ event }) =>
                event.type === "START_UPLOAD_FROM_PATHS" ? { filePaths: event.filePaths } : { filePaths: [] },
              onDone: {
                target: "uploadSettling",
                actions: [
                  assign({
                    pendingDocumentIds: ({ event }) =>
                      new Set(
                        (event.output.documents as Array<{ id: string }>)
                          .map((d) => d.id)
                          .filter((id) => input.shouldTrackPending(id)),
                      ),
                  }),
                  ({ event }) => {
                    const ids = (event.output.documents as Array<{ id: string }>)
                      .map((d) => d.id)
                      .filter((id) => input.shouldTrackPending(id));
                    input.markPendingUploads(ids);
                  },
                ],
              },
              onError: "ready",
            },
          ],
          on: {
            PIPELINE_PUSH: {
              actions: [({ event }) => input.applyPipelinePush(event.payload)],
            },
          },
        },
        uploadSettling: {
          invoke: {
            src: fromCallback(({ sendBack }) => {
              const unsubscribe = input.subscribePipeline((payload) => {
                sendBack({ type: "PIPELINE_PUSH", payload });
              });
              return () => unsubscribe();
            }),
          },
          on: {
            PIPELINE_PUSH: {
              actions: [
                ({ event }) => input.applyPipelinePush(event.payload),
                assign({
                  pendingDocumentIds: ({ context, event }) => {
                    if (!event.payload.index) return context.pendingDocumentIds;
                    if (!context.pendingDocumentIds.has(event.payload.documentId)) return context.pendingDocumentIds;
                    const next = new Set(context.pendingDocumentIds);
                    next.delete(event.payload.documentId);
                    input.consumePendingUpload(event.payload.documentId);
                    return next;
                  },
                }),
              ],
            },
          },
          always: [
            {
              guard: ({ context }) => context.pendingDocumentIds.size === 0,
              target: "ready",
            },
          ],
        },
        error: {
          on: {
            BOOT: "booting",
          },
        },
      },
    },
  );
}
