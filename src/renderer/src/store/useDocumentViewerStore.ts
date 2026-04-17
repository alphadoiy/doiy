import { create } from "zustand";

// ── Types ────────────────────────────────────────────────────────────────────

export type FileType = "pdf" | "md" | "note" | "web";

export interface ViewerDocument {
  id: string;
  originalName: string;
  fileType: FileType;
  fileSize: number;
  folderId: string;
}

export interface SelectionInfo {
  text: string;
  rect: DOMRect;
}

export interface CitationFocusTarget {
  documentId: string;
  startOffset?: number;
  endOffset?: number;
  offsetScope?: 'document' | 'region';
  page?: number;
  paragraph?: number;
  quote?: string;
  nonce: number;
}

interface DocumentViewerState {
  // Current document being viewed
  currentDocId: string | null;
  document: ViewerDocument | null;
  content: ArrayBuffer | string | null;
  mimeType: string | null;

  // Loading state
  isLoading: boolean;
  error: string | null;

  // Text selection
  selection: SelectionInfo | null;
  citationFocus: CitationFocusTarget | null;
}

interface DocumentViewerActions {
  // Document operations
  openDocument: (documentId: string) => Promise<void>;
  closeDocument: () => void;

  // Selection operations
  setSelection: (selection: SelectionInfo | null) => void;
  clearSelection: () => void;
  jumpToCitation: (input: {
    documentId: string;
    startOffset?: number;
    endOffset?: number;
    offsetScope?: 'document' | 'region';
    page?: number;
    paragraph?: number;
    quote?: string;
  }) => void;
  clearCitationFocus: () => void;

  // Reset state
  reset: () => void;
}

// ── Initial State ─────────────────────────────────────────────────────────────

const initialState: DocumentViewerState = {
  currentDocId: null,
  document: null,
  content: null,
  mimeType: null,
  isLoading: false,
  error: null,
  selection: null,
  citationFocus: null,
};

// ── Selectors ─────────────────────────────────────────────────────────────────

export const selectCurrentDocId = (s: DocumentViewerState): string | null =>
  s.currentDocId;

export const selectDocument = (s: DocumentViewerState): ViewerDocument | null =>
  s.document;

export const selectContent = (s: DocumentViewerState): ArrayBuffer | string | null =>
  s.content;

export const selectMimeType = (s: DocumentViewerState): string | null =>
  s.mimeType;

export const selectIsLoading = (s: DocumentViewerState): boolean =>
  s.isLoading;

export const selectError = (s: DocumentViewerState): string | null =>
  s.error;

export const selectSelection = (s: DocumentViewerState): SelectionInfo | null =>
  s.selection;

export const selectCitationFocus = (s: DocumentViewerState): CitationFocusTarget | null =>
  s.citationFocus;

export const selectFileType = (s: DocumentViewerState): FileType | null =>
  s.document?.fileType ?? null;

// ── Store ─────────────────────────────────────────────────────────────────────

export const useDocumentViewerStore = create<DocumentViewerState & DocumentViewerActions>(
  (set, get) => ({
    ...initialState,

    openDocument: async (documentId: string) => {
      const { currentDocId } = get();

      // Already viewing this document
      if (currentDocId === documentId) return;

      set({ isLoading: true, error: null, selection: null });

      if (!window.workbench) {
        set({ isLoading: false, error: "Workbench API not available" });
        return;
      }

      try {
        const result = await window.workbench.readDocumentContent(documentId);

        if (!result.ok) {
          set({
            isLoading: false,
            error: result.error?.message ?? "Failed to load document",
          });
          return;
        }

        const { content, mimeType, document } = result.data;

        set({
          currentDocId: documentId,
          document: {
            id: document.id,
            originalName: document.originalName,
            fileType: document.fileType,
            fileSize: document.fileSize,
            folderId: document.folderId,
          },
          content,
          mimeType,
          isLoading: false,
          error: null,
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : "Unknown error";
        set({ isLoading: false, error: message });
      }
    },

    closeDocument: () => {
      set(initialState);
    },

    setSelection: (selection: SelectionInfo | null) => {
      set({ selection });
    },

    clearSelection: () => {
      set({ selection: null });
    },

    jumpToCitation: (input) => {
      set({
        citationFocus: {
          documentId: input.documentId,
          startOffset: input.startOffset,
          endOffset: input.endOffset,
          offsetScope: input.offsetScope,
          page: input.page,
          paragraph: input.paragraph,
          quote: input.quote,
          nonce: Date.now(),
        },
      });
    },

    clearCitationFocus: () => {
      set({ citationFocus: null });
    },

    reset: () => {
      set(initialState);
    },
  })
);
