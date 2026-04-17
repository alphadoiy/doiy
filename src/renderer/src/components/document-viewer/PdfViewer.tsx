import { useState, useMemo, useEffect } from "react";
import { ZoomIn, ZoomOut, RotateCw } from "lucide-react";
import { Document, Page, pdfjs } from "react-pdf";
import HypotrochoidLoader from "../ui/HypotrochoidLoader";
import type { CitationFocusTarget } from "../../store";
import "react-pdf/dist/Page/AnnotationLayer.css";
import "react-pdf/dist/Page/TextLayer.css";

// Configure pdf.js worker (react-pdf uses its own pdfjs-dist version)
pdfjs.GlobalWorkerOptions.workerSrc = new URL(
  "pdfjs-dist/build/pdf.worker.min.mjs",
  import.meta.url
).toString();

interface PdfViewerProps {
  content: ArrayBuffer;
  citationFocus?: CitationFocusTarget | null;
  onCitationFocusConsumed?: () => void;
}

export default function PdfViewer({ content, citationFocus, onCitationFocusConsumed }: PdfViewerProps) {
  const [numPages, setNumPages] = useState<number | null>(null);
  const [scale, setScale] = useState(1.0);

  // Memoize file prop to avoid unnecessary reloads
  const file = useMemo(() => ({ data: content }), [content]);

  const handleZoomIn = () => setScale((s) => Math.min(s + 0.25, 3.0));
  const handleZoomOut = () => setScale((s) => Math.max(s - 0.25, 0.5));
  const handleResetZoom = () => setScale(1.0);

  const onDocumentLoadSuccess = ({ numPages }: { numPages: number }) => {
    setNumPages(numPages);
  };

  const onDocumentLoadError = (error: Error) => {
    console.error("[PdfViewer] Failed to load PDF:", error);
  };

  useEffect(() => {
    const highlighted: HTMLElement[] = [];
    const clearHighlights = () => {
      for (const el of highlighted) {
        el.style.backgroundColor = "";
      }
      highlighted.length = 0;
    };

    const highlightByRange = (): boolean => {
      const start = citationFocus?.startOffset;
      const end = citationFocus?.endOffset;
      if (!citationFocus || !citationFocus.page) return false;
      if (citationFocus.offsetScope !== "region") return false;
      if (!Number.isFinite(start) || !Number.isFinite(end)) return false;
      if (typeof start !== "number" || typeof end !== "number" || end <= start) return false;

      const pageScope = document.getElementById(`pdf-page-anchor-${citationFocus.page}`);
      if (!pageScope) return false;
      const textRoots = Array.from(pageScope.querySelectorAll(".react-pdf__Page__textContent"));
      if (textRoots.length === 0) return false;

      let firstMatched: HTMLElement | null = null;
      for (const root of textRoots) {
        const spans = Array.from(root.querySelectorAll("span")) as HTMLElement[];
        let cursor = 0;
        for (const span of spans) {
          const text = span.textContent ?? "";
          const spanStart = cursor;
          const spanEnd = cursor + text.length;
          cursor = spanEnd;
          const overlaps = spanEnd > start && spanStart < end;
          if (!overlaps) continue;
          span.style.backgroundColor = "rgba(250, 204, 21, 0.35)";
          highlighted.push(span);
          firstMatched ??= span;
        }
      }

      if (!firstMatched) return false;
      firstMatched.scrollIntoView({ behavior: "smooth", block: "center" });
      return true;
    };

    if (!citationFocus) return;
    clearHighlights();

    if (highlightByRange()) {
      onCitationFocusConsumed?.();
      return () => clearHighlights();
    }

    const normalizedQuote = citationFocus.quote?.trim().replace(/\s+/g, " ").slice(0, 80);
    if (normalizedQuote) {
      const pageScope = citationFocus.page
        ? document.getElementById(`pdf-page-anchor-${citationFocus.page}`)
        : document.querySelector(".pdf-viewer-scroll");
      const textRoots = Array.from((pageScope ?? document).querySelectorAll(".react-pdf__Page__textContent"));
      for (const root of textRoots) {
        const spans = Array.from(root.querySelectorAll("span"));
        const targetSpan = spans.find((span) => {
          const text = span.textContent?.trim().replace(/\s+/g, " ");
          return Boolean(text && (text.includes(normalizedQuote) || normalizedQuote.includes(text)));
        });
        if (targetSpan) {
          targetSpan.style.backgroundColor = "rgba(250, 204, 21, 0.35)";
          highlighted.push(targetSpan);
          targetSpan.scrollIntoView({ behavior: "smooth", block: "center" });
          onCitationFocusConsumed?.();
          return () => clearHighlights();
        }
      }
    }

    if (citationFocus.page) {
      const target = document.getElementById(`pdf-page-anchor-${citationFocus.page}`);
      if (!target) return;
      target.scrollIntoView({ behavior: "smooth", block: "start" });
      onCitationFocusConsumed?.();
    }
    return () => clearHighlights();
  }, [
    citationFocus?.nonce,
    citationFocus?.page,
    citationFocus?.quote,
    citationFocus?.startOffset,
    citationFocus?.endOffset,
    citationFocus?.offsetScope,
    numPages,
    onCitationFocusConsumed,
  ]);

  return (
    <div className="flex-1 flex flex-col min-h-0">
      {/* Toolbar */}
      <div className="h-10 min-h-10 px-4 flex items-center justify-between border-b border-(--kb-border) bg-(--kb-card)">
        <div className="flex items-center gap-1">
          <button
            onClick={handleZoomOut}
            className="w-8 h-8 rounded flex items-center justify-center text-(--on-surface-variant) hover:bg-(--hover-bg) transition-colors"
            title="缩小"
          >
            <ZoomOut size={16} />
          </button>
          <span className="w-14 text-center text-sm text-(--on-surface-variant)">
            {Math.round(scale * 100)}%
          </span>
          <button
            onClick={handleZoomIn}
            className="w-8 h-8 rounded flex items-center justify-center text-(--on-surface-variant) hover:bg-(--hover-bg) transition-colors"
            title="放大"
          >
            <ZoomIn size={16} />
          </button>
          <button
            onClick={handleResetZoom}
            className="w-8 h-8 rounded flex items-center justify-center text-(--on-surface-variant) hover:bg-(--hover-bg) transition-colors ml-2"
            title="重置缩放"
          >
            <RotateCw size={14} />
          </button>
        </div>
        <div className="text-xs text-(--on-surface-variant)">
          共 {numPages ?? 0} 页
        </div>
      </div>

      {/* Pages container */}
      <div className="flex-1 overflow-auto bg-neutral-100 dark:bg-neutral-900 pdf-viewer-scroll">
        <div className="flex flex-col items-center gap-4 py-6">
          <Document
            file={file}
            onLoadSuccess={onDocumentLoadSuccess}
            onLoadError={onDocumentLoadError}
            loading={
              <HypotrochoidLoader
                size={24}
                label="解析 PDF 中..."
                decorative={false}
                className="text-(--on-surface-variant)"
              />
            }
            error={
              <div className="text-sm text-red-500">PDF 加载失败</div>
            }
          >
            {numPages &&
              Array.from({ length: numPages }, (_, i) => i + 1).map((pageNumber) => (
                <div key={pageNumber} id={`pdf-page-anchor-${pageNumber}`}>
                  <Page
                    pageNumber={pageNumber}
                    scale={scale}
                    renderTextLayer={true}
                    renderAnnotationLayer={true}
                    loading={
                      <div className="flex items-center justify-center bg-white shadow-lg text-(--on-surface-variant)" style={{ minHeight: 200 }}>
                        <HypotrochoidLoader size={20} />
                      </div>
                    }
                    className="shadow-lg"
                  />
                </div>
              ))}
          </Document>
        </div>
      </div>
    </div>
  );
}
