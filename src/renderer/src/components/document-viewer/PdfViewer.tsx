import { useState, useMemo, useEffect, useRef, useCallback } from "react";
import { ZoomIn, ZoomOut, RotateCw } from "lucide-react";
import { Document, Page, pdfjs } from "react-pdf";
import HypotrochoidLoader from "../ui/HypotrochoidLoader";
import type { CitationFocusTarget } from "../../store";
import { getLogger } from "../../lib/logger";
import "react-pdf/dist/Page/AnnotationLayer.css";
import "react-pdf/dist/Page/TextLayer.css";

const logger = getLogger("document.pdf-viewer");

pdfjs.GlobalWorkerOptions.workerSrc = new URL(
  "pdfjs-dist/build/pdf.worker.min.mjs",
  import.meta.url
).toString();

const PAGE_BUFFER = 2;
const ESTIMATED_PAGE_HEIGHT = 842;

interface PdfViewerProps {
  content: ArrayBuffer;
  citationFocus?: CitationFocusTarget | null;
  onCitationFocusConsumed?: () => void;
}

function useVisiblePages(
  scrollRef: React.RefObject<HTMLDivElement | null>,
  numPages: number | null,
  forcedPage: number | null,
): Set<number> {
  const [visible, setVisible] = useState<Set<number>>(() => new Set([1, 2, 3]));
  const observerRef = useRef<IntersectionObserver | null>(null);

  useEffect(() => {
    if (!numPages || !scrollRef.current) return;

    const root = scrollRef.current;
    const entries = new Map<number, boolean>();

    observerRef.current = new IntersectionObserver(
      (observed) => {
        for (const entry of observed) {
          const page = Number((entry.target as HTMLElement).dataset.page);
          if (!Number.isFinite(page)) continue;
          entries.set(page, entry.isIntersecting);
        }

        const visiblePages = new Set<number>();
        for (const [page, isVisible] of entries) {
          if (isVisible) {
            for (let p = Math.max(1, page - PAGE_BUFFER); p <= Math.min(numPages, page + PAGE_BUFFER); p++) {
              visiblePages.add(p);
            }
          }
        }

        if (forcedPage && forcedPage >= 1 && forcedPage <= numPages) {
          visiblePages.add(forcedPage);
        }

        if (visiblePages.size === 0) {
          visiblePages.add(1);
        }

        setVisible(visiblePages);
      },
      { root, rootMargin: "200px 0px", threshold: 0 },
    );

    const anchors = root.querySelectorAll("[data-page]");
    for (const anchor of anchors) {
      observerRef.current.observe(anchor);
    }

    return () => {
      observerRef.current?.disconnect();
      observerRef.current = null;
    };
  }, [numPages, scrollRef, forcedPage]);

  return visible;
}

export default function PdfViewer({ content, citationFocus, onCitationFocusConsumed }: PdfViewerProps) {
  const [numPages, setNumPages] = useState<number | null>(null);
  const [scale, setScale] = useState(1.0);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const pageHeights = useRef<Map<number, number>>(new Map());

  const forcedPage = citationFocus?.page ?? null;
  const visiblePages = useVisiblePages(scrollRef, numPages, forcedPage);

  const file = useMemo(() => ({ data: content }), [content]);

  const handleZoomIn = () => setScale((s) => Math.min(s + 0.25, 3.0));
  const handleZoomOut = () => setScale((s) => Math.max(s - 0.25, 0.5));
  const handleResetZoom = () => setScale(1.0);

  const onDocumentLoadSuccess = ({ numPages }: { numPages: number }) => {
    setNumPages(numPages);
  };

  const onDocumentLoadError = (error: Error) => {
    logger.error({ err: error.message, stack: error.stack }, "Failed to load PDF");
  };

  const handlePageRenderSuccess = useCallback((pageNumber: number) => {
    const anchor = document.getElementById(`pdf-page-anchor-${pageNumber}`);
    if (anchor) {
      pageHeights.current.set(pageNumber, anchor.offsetHeight);
    }
  }, []);

  const getPageHeight = useCallback((pageNumber: number): number => {
    return pageHeights.current.get(pageNumber) ?? Math.round(ESTIMATED_PAGE_HEIGHT * scale);
  }, [scale]);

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

    const tryHighlight = () => {
      if (highlightByRange()) {
        onCitationFocusConsumed?.();
        return true;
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
            return true;
          }
        }
      }

      if (citationFocus.page) {
        const target = document.getElementById(`pdf-page-anchor-${citationFocus.page}`);
        if (target) {
          target.scrollIntoView({ behavior: "smooth", block: "start" });
          onCitationFocusConsumed?.();
          return true;
        }
      }

      return false;
    };

    // The target page may not be rendered yet (virtualized out);
    // retry after a short delay to allow the forced page to mount.
    if (!tryHighlight()) {
      const retryTimer = window.setTimeout(() => tryHighlight(), 300);
      return () => {
        window.clearTimeout(retryTimer);
        clearHighlights();
      };
    }

    return () => clearHighlights();
  }, [
    citationFocus,
    citationFocus?.nonce,
    citationFocus?.page,
    citationFocus?.quote,
    citationFocus?.startOffset,
    citationFocus?.endOffset,
    citationFocus?.offsetScope,
    citationFocus,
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
      <div ref={scrollRef} className="pdf-viewer-scroll doiy-scrollbar-stable flex-1 overflow-auto bg-neutral-100 dark:bg-neutral-900">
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
              Array.from({ length: numPages }, (_, i) => i + 1).map((pageNumber) => {
                const isVisible = visiblePages.has(pageNumber);
                return (
                  <div
                    key={pageNumber}
                    id={`pdf-page-anchor-${pageNumber}`}
                    data-page={pageNumber}
                  >
                    {isVisible ? (
                      <Page
                        pageNumber={pageNumber}
                        scale={scale}
                        renderTextLayer={true}
                        renderAnnotationLayer={true}
                        onRenderSuccess={() => handlePageRenderSuccess(pageNumber)}
                        loading={
                          <div
                            className="flex items-center justify-center bg-white shadow-lg text-(--on-surface-variant)"
                            style={{ minHeight: getPageHeight(pageNumber) }}
                          >
                            <HypotrochoidLoader size={20} />
                          </div>
                        }
                        className="shadow-lg"
                      />
                    ) : (
                      <div
                        className="bg-white shadow-lg"
                        style={{ height: getPageHeight(pageNumber), width: Math.round(595 * scale) }}
                      />
                    )}
                  </div>
                );
              })}
          </Document>
        </div>
      </div>
    </div>
  );
}
