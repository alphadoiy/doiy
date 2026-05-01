import type { Document } from "@/shared/ipc";

interface CreateDocumentFromNoteAndRefreshOptions {
  noteId: string;
  folderId: string;
  setError: (message: string) => void;
  loadDocuments: (folderId: string) => Promise<unknown>;
  getCurrentFolderId: () => string | null;
}

export async function createDocumentFromNoteAndRefresh({
  noteId,
  folderId,
  setError,
  loadDocuments,
  getCurrentFolderId,
}: CreateDocumentFromNoteAndRefreshOptions): Promise<Document | null> {
  const api = window.workbench;
  if (!api) return null;

  try {
    const res = await api.createDocumentFromNote(noteId, folderId);
    if (!res.ok) {
      setError(res.error.message);
      return null;
    }

    const document = res.data.document;
    if (getCurrentFolderId() === folderId) {
      await loadDocuments(folderId);
    }

    return document;
  } catch (e) {
    const message = e instanceof Error ? e.message : "Unknown error";
    setError(message);
    return null;
  }
}
