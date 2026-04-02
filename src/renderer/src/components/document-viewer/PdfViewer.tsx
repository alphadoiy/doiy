import { useState, useMemo } from "react";
import { ZoomIn, ZoomOut, RotateCw } from "lucide-react";
import { Document, Page, pdfjs } from "react-pdf";
import HypotrochoidLoader from "../ui/HypotrochoidLoader";
import "react-pdf/dist/Page/AnnotationLayer.css";
import "react-pdf/dist/Page/TextLayer.css";

// Configure pdf.js worker (react-pdf uses its own pdfjs-dist version)
pdfjs.GlobalWorkerOptions.workerSrc = new URL(
  "pdfjs-dist/build/pdf.worker.min.mjs",
  import.meta.url
).toString();

interface PdfViewerProps {
  content: ArrayBuffer;
}

export default function PdfViewer({ content }: PdfViewerProps) {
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
                <Page
                  key={pageNumber}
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
              ))}
          </Document>
        </div>
      </div>
    </div>
  );
}
