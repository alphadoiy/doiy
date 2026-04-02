import { useEffect, useRef, useState } from "react";
import { Loader2, ZoomIn, ZoomOut, RotateCw } from "lucide-react";
import * as pdfjs from "pdfjs-dist";
import { TextLayer } from "pdfjs-dist";
import type { PDFDocumentProxy, PDFPageProxy } from "pdfjs-dist";

// Configure pdf.js worker
pdfjs.GlobalWorkerOptions.workerSrc = new URL(
  "pdfjs-dist/build/pdf.worker.min.mjs",
  import.meta.url
).toString();

interface PdfViewerProps {
  content: ArrayBuffer;
}

interface PageInfo {
  pageNumber: number;
  viewport: ReturnType<PDFPageProxy["getViewport"]>;
}

export default function PdfViewer({ content }: PdfViewerProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [pdfDoc, setPdfDoc] = useState<PDFDocumentProxy | null>(null);
  const [pages, setPages] = useState<PageInfo[]>([]);
  const [scale, setScale] = useState(1.0);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Load PDF document
  useEffect(() => {
    let cancelled = false;

    const loadPdf = async () => {
      setIsLoading(true);
      setError(null);

      try {
        const loadingTask = pdfjs.getDocument({ data: content });
        const pdf = await loadingTask.promise;

        if (cancelled) {
          pdf.destroy();
          return;
        }

        setPdfDoc(pdf);

        // Get page info
        const pageInfos: PageInfo[] = [];
        for (let i = 1; i <= pdf.numPages; i++) {
          const page = await pdf.getPage(i);
          const viewport = page.getViewport({ scale: 1.0 });
          pageInfos.push({ pageNumber: i, viewport });
        }

        if (!cancelled) {
          setPages(pageInfos);
          setIsLoading(false);
        }
      } catch (err) {
        if (!cancelled) {
          const message = err instanceof Error ? err.message : "Failed to load PDF";
          setError(message);
          setIsLoading(false);
        }
      }
    };

    void loadPdf();

    return () => {
      cancelled = true;
      if (pdfDoc) {
        pdfDoc.destroy();
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [content]);

  const handleZoomIn = () => setScale((s) => Math.min(s + 0.25, 3.0));
  const handleZoomOut = () => setScale((s) => Math.max(s - 0.25, 0.5));
  const handleResetZoom = () => setScale(1.0);

  if (isLoading) {
    return (
      <div className="flex-1 flex items-center justify-center">
        <div className="flex flex-col items-center gap-3 text-(--on-surface-variant)">
          <Loader2 size={24} className="animate-spin" />
          <span className="text-sm">解析 PDF 中...</span>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex-1 flex items-center justify-center">
        <div className="text-sm text-red-500">{error}</div>
      </div>
    );
  }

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
          共 {pdfDoc?.numPages ?? 0} 页
        </div>
      </div>

      {/* Pages container */}
      <div
        ref={containerRef}
        className="flex-1 overflow-auto bg-neutral-100 dark:bg-neutral-900 pdf-viewer-scroll"
      >
        <div className="flex flex-col items-center gap-4 py-6">
          {pages.map((pageInfo) => (
            <PdfPage
              key={pageInfo.pageNumber}
              pdfDoc={pdfDoc!}
              pageNumber={pageInfo.pageNumber}
              scale={scale}
            />
          ))}
        </div>
      </div>
    </div>
  );
}

// Individual page component
interface PdfPageProps {
  pdfDoc: PDFDocumentProxy;
  pageNumber: number;
  scale: number;
}

function PdfPage({ pdfDoc, pageNumber, scale }: PdfPageProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const textLayerRef = useRef<HTMLDivElement>(null);
  const [isRendering, setIsRendering] = useState(true);

  useEffect(() => {
    let cancelled = false;

    const renderPage = async () => {
      setIsRendering(true);

      try {
        const page = await pdfDoc.getPage(pageNumber);

        if (cancelled) return;

        const viewport = page.getViewport({ scale });
        const canvas = canvasRef.current;
        const textLayer = textLayerRef.current;

        if (!canvas || !textLayer) return;

        // Set canvas dimensions
        const context = canvas.getContext("2d");
        if (!context) return;

        // Handle high DPI displays
        const dpr = window.devicePixelRatio || 1;
        canvas.width = viewport.width * dpr;
        canvas.height = viewport.height * dpr;
        canvas.style.width = `${viewport.width}px`;
        canvas.style.height = `${viewport.height}px`;
        context.scale(dpr, dpr);

        // Render the page
        await page.render({
          canvasContext: context,
          viewport,
        }).promise;

        if (cancelled) return;

        // Clear previous text layer
        textLayer.innerHTML = "";
        textLayer.style.width = `${viewport.width}px`;
        textLayer.style.height = `${viewport.height}px`;

        // Get text content and render text layer for selection
        const textContent = await page.getTextContent();

        if (cancelled) return;

        // Render text layer using pdf.js TextLayer class
        const textLayerInstance = new TextLayer({
          textContentSource: textContent,
          container: textLayer,
          viewport,
        });
        await textLayerInstance.render();

        setIsRendering(false);
      } catch (err) {
        console.error(`[PdfPage] Failed to render page ${pageNumber}:`, err);
        setIsRendering(false);
      }
    };

    void renderPage();

    return () => {
      cancelled = true;
    };
  }, [pdfDoc, pageNumber, scale]);

  return (
    <div
      className="relative shadow-lg bg-white"
      style={{ minHeight: 200 }}
    >
      <canvas ref={canvasRef} className="block" />
      <div
        ref={textLayerRef}
        className="absolute top-0 left-0 text-layer"
      />
      {isRendering && (
        <div className="absolute inset-0 flex items-center justify-center bg-white/80">
          <Loader2 size={20} className="animate-spin text-(--on-surface-variant)" />
        </div>
      )}
    </div>
  );
}
