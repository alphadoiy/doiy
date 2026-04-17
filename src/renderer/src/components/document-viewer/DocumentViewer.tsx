import { useEffect } from "react";
import {
  useDocumentViewerStore,
  selectContent,
  selectCitationFocus,
  selectFileType,
  selectViewerIsLoading,
  selectViewerError,
  selectDocument,
} from "../../store";
import PdfViewer from "./PdfViewer";
import MarkdownViewer from "./MarkdownViewer";
import NoteViewer from "./NoteViewer";
import SelectionPopover from "./SelectionPopover";
import HypotrochoidLoader from "../ui/HypotrochoidLoader";

interface DocumentViewerProps {
  documentId: string;
}

export default function DocumentViewer({ documentId }: DocumentViewerProps) {
  const content = useDocumentViewerStore(selectContent);
  const fileType = useDocumentViewerStore(selectFileType);
  const isLoading = useDocumentViewerStore(selectViewerIsLoading);
  const error = useDocumentViewerStore(selectViewerError);
  const document = useDocumentViewerStore(selectDocument);
  const citationFocus = useDocumentViewerStore(selectCitationFocus);
  const openDocument = useDocumentViewerStore((s) => s.openDocument);
  const closeDocument = useDocumentViewerStore((s) => s.closeDocument);
  const clearCitationFocus = useDocumentViewerStore((s) => s.clearCitationFocus);

  useEffect(() => {
    void openDocument(documentId);

    return () => {
      closeDocument();
    };
  }, [documentId, openDocument, closeDocument]);

  if (isLoading) {
    return (
      <div className="flex-1 flex items-center justify-center min-h-0">
        <HypotrochoidLoader
          size={32}
          label="加载中..."
          decorative={false}
          className="text-(--on-surface-variant)"
        />
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex-1 flex items-center justify-center min-h-0">
        <div className="flex flex-col items-center gap-3 max-w-md text-center px-6">
          <div className="w-12 h-12 rounded-full bg-red-500/10 flex items-center justify-center">
            <span className="text-2xl">⚠️</span>
          </div>
          <h3 className="text-base font-medium text-(--on-surface)">无法加载文档</h3>
          <p className="text-sm text-(--on-surface-variant)">{error}</p>
        </div>
      </div>
    );
  }

  if (!content || !fileType || !document) {
    return (
      <div className="flex-1 flex items-center justify-center min-h-0">
        <div className="text-(--on-surface-variant) text-sm">未找到文档内容</div>
      </div>
    );
  }

  const activeCitationFocus =
    citationFocus && citationFocus.documentId === document.id ? citationFocus : null;

  return (
    <div className="flex-1 flex flex-col min-h-0 relative">
      {/* Viewer header */}
      <header className="h-11 min-h-11 px-4 flex items-center border-b border-(--kb-border) bg-(--kb-card)">
        <span className="text-sm font-medium text-(--on-surface) truncate">
          {document.originalName}
        </span>
      </header>

      {/* Content area */}
      <div className="flex-1 min-h-0 overflow-hidden flex flex-col">
        {fileType === "pdf" ? (
          <PdfViewer
            content={content as ArrayBuffer}
            citationFocus={activeCitationFocus}
            onCitationFocusConsumed={clearCitationFocus}
          />
        ) : fileType === "note" ? (
          <NoteViewer
            content={content as string}
            citationFocus={activeCitationFocus}
            onCitationFocusConsumed={clearCitationFocus}
          />
        ) : (
          <MarkdownViewer
            content={content as string}
            citationFocus={activeCitationFocus}
            onCitationFocusConsumed={clearCitationFocus}
          />
        )}
      </div>

      {/* Selection popover (portal) */}
      <SelectionPopover />
    </div>
  );
}
