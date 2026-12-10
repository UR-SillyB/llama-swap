import { useEffect, useRef, useState } from "react";
import * as pdfjsLib from "pdfjs-dist";
import pdfjsWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { ChevronLeft, ChevronRight, ExternalLink, Loader2, ZoomIn, ZoomOut } from "lucide-react";

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfjsWorkerUrl;

interface PdfViewerProps {
  url: string;
  filename: string;
}

const IMAGE_RE = /\.(png|jpe?g|webp|bmp|gif|tiff?|svg)$/i;

export function PdfViewer({ url, filename }: PdfViewerProps) {
  const isImage = IMAGE_RE.test(filename);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [doc, setDoc] = useState<pdfjsLib.PDFDocumentProxy | null>(null);
  const [pageNum, setPageNum] = useState(1);
  const [numPages, setNumPages] = useState(0);
  const [scale, setScale] = useState(1.25);
  const [loading, setLoading] = useState(!isImage);
  const [rendering, setRendering] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isImage) {
      setDoc(null);
      setLoading(false);
      setError(null);
      return;
    }
    let cancelled = false;
    let loadedDoc: pdfjsLib.PDFDocumentProxy | null = null;
    setLoading(true);
    setError(null);
    setDoc(null);
    setPageNum(1);
    setNumPages(0);

    const task = pdfjsLib.getDocument({ url, withCredentials: false });
    task.promise
      .then((pdf) => {
        if (cancelled) {
          void pdf.cleanup();
          return;
        }
        loadedDoc = pdf;
        setDoc(pdf);
        setNumPages(pdf.numPages);
        setLoading(false);
      })
      .catch((err: Error) => {
        if (!cancelled) {
          setError(err?.message || "PDF 加载失败");
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
      void task.destroy();
      if (loadedDoc) void loadedDoc.cleanup();
    };
  }, [url, isImage]);

  useEffect(() => {
    if (!doc || !canvasRef.current) return;
    let cancelled = false;
    let renderTask: pdfjsLib.RenderTask | null = null;
    setRendering(true);

    doc
      .getPage(pageNum)
      .then((page) => {
        if (cancelled || !canvasRef.current) return;
        const dpr = window.devicePixelRatio || 1;
        const viewport = page.getViewport({ scale });
        const canvas = canvasRef.current;
        const ctx = canvas.getContext("2d");
        if (!ctx) return;

        canvas.width = Math.floor(viewport.width * dpr);
        canvas.height = Math.floor(viewport.height * dpr);
        canvas.style.width = `${Math.floor(viewport.width)}px`;
        canvas.style.height = `${Math.floor(viewport.height)}px`;

        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        renderTask = page.render({ canvasContext: ctx, viewport, canvas });
        return renderTask.promise;
      })
      .then(() => {
        if (!cancelled) setRendering(false);
      })
      .catch((err: Error) => {
        if (!cancelled && err?.name !== "RenderingCancelledException") {
          setError(err?.message || "页面渲染失败");
          setRendering(false);
        }
      });

    return () => {
      cancelled = true;
      renderTask?.cancel();
    };
  }, [doc, pageNum, scale]);

  if (isImage) {
    return (
      <div className="flex-1 min-h-0 flex flex-col bg-surface-sunken">
        <div className="shrink-0 h-10 border-b border-border bg-card px-3 flex items-center justify-between text-xs">
          <span className="text-muted-foreground truncate">{filename}</span>
          <a
            href={url}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 text-link hover:underline shrink-0"
          >
            新窗口打开 <ExternalLink className="h-3 w-3" />
          </a>
        </div>
        <div className="flex-1 min-h-0 overflow-auto p-6 flex items-center justify-center">
          <img src={url} alt={filename} className="max-w-full max-h-full rounded-lg border border-border shadow-sm object-contain" />
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-surface-sunken">
      <div className="shrink-0 h-10 border-b border-border bg-card px-3 flex items-center gap-2 text-xs">
        <div className="flex items-center gap-1">
          <button
            type="button"
            disabled={pageNum <= 1}
            onClick={() => setPageNum((p) => Math.max(1, p - 1))}
            className="p-1 rounded-md border border-border hover:bg-accent disabled:opacity-40 cursor-pointer"
            title="上一页"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
          </button>
          <span className="px-2 font-mono tabular-nums text-muted-foreground">
            {numPages > 0 ? `${pageNum} / ${numPages}` : "—"}
          </span>
          <button
            type="button"
            disabled={pageNum >= numPages}
            onClick={() => setPageNum((p) => Math.min(numPages, p + 1))}
            className="p-1 rounded-md border border-border hover:bg-accent disabled:opacity-40 cursor-pointer"
            title="下一页"
          >
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="h-4 w-px bg-border mx-1" />

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setScale((s) => Math.max(0.5, Number((s - 0.25).toFixed(2))))}
            className="p-1 rounded-md border border-border hover:bg-accent cursor-pointer"
            title="缩小"
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
          <span className="w-12 text-center font-mono tabular-nums text-muted-foreground">
            {Math.round(scale * 100)}%
          </span>
          <button
            type="button"
            onClick={() => setScale((s) => Math.min(3, Number((s + 0.25).toFixed(2))))}
            className="p-1 rounded-md border border-border hover:bg-accent cursor-pointer"
            title="放大"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>
        </div>

        {rendering && <Loader2 className="h-3.5 w-3.5 animate-spin text-primary ml-1" />}

        <a
          href={url}
          target="_blank"
          rel="noreferrer"
          className="ml-auto inline-flex items-center gap-1 text-link hover:underline shrink-0"
        >
          新窗口打开 <ExternalLink className="h-3 w-3" />
        </a>
      </div>

      <div className="flex-1 min-h-0 overflow-auto p-4 sm:p-6 flex justify-center items-start">
        {loading ? (
          <div className="flex items-center gap-2 text-xs text-muted-foreground py-16">
            <Loader2 className="h-4 w-4 animate-spin text-primary" />
            正在用 pdf.js 加载文档…
          </div>
        ) : error ? (
          <div className="rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-xs text-destructive-fg">
            {error}
          </div>
        ) : (
          <canvas ref={canvasRef} className="rounded-lg border border-border bg-white shadow-sm" />
        )}
      </div>
    </div>
  );
}

export default PdfViewer;
