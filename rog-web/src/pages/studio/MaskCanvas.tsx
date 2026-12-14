import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import { Eraser, Paintbrush, Trash2, Undo2 } from "lucide-react";
import { cn } from "@/lib/format";

interface Stroke {
  points: Array<{ x: number; y: number }>;
  size: number;
  erase: boolean;
}

export interface MaskCanvasHandle {
  exportMaskBlob: () => Promise<Blob | null>;
  hasStrokes: () => boolean;
  clear: () => void;
}

const MAX_MASK_EDGE = 3072;
const MAX_UNDO = 24;

interface MaskCanvasProps {
  srcUrl: string;
  /** indigo=重绘, red=消除 */
  tone?: "indigo" | "red";
  className?: string;
}

export const MaskCanvas = forwardRef<MaskCanvasHandle, MaskCanvasProps>(function MaskCanvas(
  { srcUrl, tone = "indigo", className },
  ref,
) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const maskRef = useRef<HTMLCanvasElement | null>(null);
  const overlayRef = useRef<HTMLCanvasElement | null>(null);
  const imgElRef = useRef<HTMLImageElement | null>(null);
  const strokesRef = useRef<Stroke[]>([]);
  const undoRef = useRef<Stroke[][]>([]);
  const drawingRef = useRef(false);
  const [imgSize, setImgSize] = useState<{ w: number; h: number } | null>(null);
  const [brush, setBrush] = useState(36);
  const [eraser, setEraser] = useState(false);
  const [strokeCount, setStrokeCount] = useState(0);

  const strokeColor = tone === "red" ? "248, 113, 113" : "129, 140, 248";

  const redraw = useCallback(() => {
    const canvas = canvasRef.current;
    const mask = maskRef.current;
    const overlay = overlayRef.current;
    const img = imgElRef.current;
    if (!canvas || !mask || !overlay || !img || !img.complete) return;
    const ctx = canvas.getContext("2d");
    const mctx = mask.getContext("2d");
    const octx = overlay.getContext("2d");
    if (!ctx || !mctx || !octx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    mctx.clearRect(0, 0, mask.width, mask.height);
    for (const stroke of strokesRef.current) {
      if (stroke.points.length === 0) continue;
      // 白色不透明蒙版层（导出用）
      mctx.save();
      mctx.globalCompositeOperation = stroke.erase ? "destination-out" : "source-over";
      mctx.strokeStyle = "#ffffff";
      mctx.fillStyle = "#ffffff";
      mctx.lineWidth = stroke.size;
      mctx.lineCap = "round";
      mctx.lineJoin = "round";
      paintStroke(mctx, stroke);
      mctx.restore();
    }
    octx.clearRect(0, 0, overlay.width, overlay.height);
    octx.drawImage(mask, 0, 0);
    octx.globalCompositeOperation = "source-in";
    octx.fillStyle = `rgba(${strokeColor}, 0.55)`;
    octx.fillRect(0, 0, overlay.width, overlay.height);
    octx.globalCompositeOperation = "source-over";
    ctx.drawImage(overlay, 0, 0);
    setStrokeCount(strokesRef.current.length);
  }, [strokeColor]);

  useEffect(() => {
    strokesRef.current = [];
    undoRef.current = [];
    imgElRef.current = null;
    setImgSize(null);
    setStrokeCount(0);
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      imgElRef.current = img;
      const scale = Math.min(1, MAX_MASK_EDGE / Math.max(img.naturalWidth, img.naturalHeight));
      const w = Math.max(1, Math.round(img.naturalWidth * scale));
      const h = Math.max(1, Math.round(img.naturalHeight * scale));
      const canvas = canvasRef.current;
      if (!canvas) return;
      canvas.width = w;
      canvas.height = h;
      if (!maskRef.current) maskRef.current = document.createElement("canvas");
      if (!overlayRef.current) overlayRef.current = document.createElement("canvas");
      maskRef.current.width = w;
      maskRef.current.height = h;
      overlayRef.current.width = w;
      overlayRef.current.height = h;
      setImgSize({ w, h });
    };
    img.src = srcUrl;
    return () => { img.onload = null; };
  }, [srcUrl]);

  useEffect(() => {
    if (imgSize) redraw();
  }, [imgSize, redraw]);

  const pointFromEvent = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    const sx = canvas.width / rect.width;
    const sy = canvas.height / rect.height;
    return { x: (e.clientX - rect.left) * sx, y: (e.clientY - rect.top) * sy };
  };

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!imgSize) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    undoRef.current.push(strokesRef.current.slice());
    if (undoRef.current.length > MAX_UNDO) undoRef.current.shift();
    drawingRef.current = true;
    strokesRef.current.push({ points: [pointFromEvent(e)], size: brush * (imgSize.w / 1024 || 1) + 6, erase: eraser });
    redraw();
  };

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current) return;
    const stroke = strokesRef.current[strokesRef.current.length - 1];
    if (!stroke) return;
    stroke.points.push(pointFromEvent(e));
    redraw();
  };

  const onPointerUp = () => {
    drawingRef.current = false;
  };

  const undo = () => {
    const prev = undoRef.current.pop();
    if (prev) {
      strokesRef.current = prev;
      redraw();
    }
  };

  const clear = () => {
    strokesRef.current = [];
    undoRef.current = [];
    redraw();
  };

  useImperativeHandle(ref, () => ({
    hasStrokes: () => strokesRef.current.some((s) => !s.erase && s.points.length > 0),
    clear,
    exportMaskBlob: () =>
      new Promise<Blob | null>((resolve) => {
        const mask = maskRef.current;
        const pixels = mask?.getContext("2d")?.getImageData(0, 0, mask.width, mask.height).data;
        if (!mask || !pixels || !pixels.some((channel, index) => index % 4 === 3 && channel > 0)) {
          resolve(null);
          return;
        }
        // ComfyUI/网关约定：白=处理区域，黑=保留区域
        const out = document.createElement("canvas");
        out.width = mask.width;
        out.height = mask.height;
        const octx = out.getContext("2d");
        if (!octx) {
          resolve(null);
          return;
        }
        octx.fillStyle = "#000000";
        octx.fillRect(0, 0, out.width, out.height);
        octx.drawImage(mask, 0, 0);
        out.toBlob((blob) => resolve(blob), "image/png");
      }),
  }));

  return (
    <div className={cn("flex flex-col gap-2", className)}>
      <div className="flex items-center gap-3 flex-wrap rounded-lg border border-border bg-card px-3 py-2">
        <Paintbrush className="h-4 w-4 text-primary shrink-0" />
        <input
          type="range"
          min={6}
          max={96}
          value={brush}
          onChange={(e) => setBrush(Number(e.target.value))}
          className="w-28 accent-[var(--primary)]"
          aria-label="画笔粗细"
        />
        <span className="text-[11px] text-subtle-foreground tabular-nums w-8">{brush}px</span>
        <button
          type="button"
          onClick={() => setEraser((v) => !v)}
          className={cn(
            "flex items-center gap-1 rounded-md px-2 py-1 text-[12px] border transition-colors",
            eraser
              ? "bg-warning text-warning-fg border-warning"
              : "border-border text-muted-foreground hover:text-foreground",
          )}
        >
          <Eraser className="h-3.5 w-3.5" />
          橡皮
        </button>
        <button
          type="button"
          onClick={undo}
          disabled={strokeCount === 0}
          className="flex items-center gap-1 rounded-md border border-border px-2 py-1 text-[12px] text-muted-foreground hover:text-foreground disabled:opacity-40 transition-colors"
        >
          <Undo2 className="h-3.5 w-3.5" />
          撤销
        </button>
        <button
          type="button"
          onClick={clear}
          disabled={strokeCount === 0}
          className="flex items-center gap-1 rounded-md border border-border px-2 py-1 text-[12px] text-muted-foreground hover:text-destructive disabled:opacity-40 transition-colors"
        >
          <Trash2 className="h-3.5 w-3.5" />
          清空
        </button>
        <span className="ml-auto text-[11px] text-subtle-foreground">
          {strokeCount > 0 ? `已涂 ${strokeCount} 笔 · 白色区域将被处理` : "在图上涂抹要处理的区域"}
        </span>
      </div>
      <div className="relative rounded-xl border border-border bg-surface-sunken overflow-hidden flex items-center justify-center p-2">
        <canvas
          ref={canvasRef}
          className="block max-h-[64vh] w-auto max-w-full h-auto touch-none cursor-crosshair rounded-lg"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerLeave={onPointerUp}
        />
        {!imgSize && (
          <div className="absolute inset-0 flex items-center justify-center text-[12px] text-subtle-foreground">
            蒙版画布加载中...
          </div>
        )}
      </div>
    </div>
  );
});

function paintStroke(ctx: CanvasRenderingContext2D, stroke: Stroke) {
  const pts = stroke.points;
  if (pts.length === 1) {
    ctx.beginPath();
    ctx.arc(pts[0].x, pts[0].y, ctx.lineWidth / 2, 0, Math.PI * 2);
    ctx.fill();
    return;
  }
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
  ctx.stroke();
}

// ---------- 前后对比滑块 ----------

interface CompareSliderProps {
  beforeUrl: string;
  afterUrl: string;
  beforeLabel?: string;
  afterLabel?: string;
  className?: string;
}

export function CompareSlider({ beforeUrl, afterUrl, beforeLabel = "原图", afterLabel = "结果", className }: CompareSliderProps) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [pct, setPct] = useState(50);
  const draggingRef = useRef(false);

  const updateFromClientX = useCallback((clientX: number) => {
    const rect = wrapRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0) return;
    const p = ((clientX - rect.left) / rect.width) * 100;
    setPct(Math.max(2, Math.min(98, p)));
  }, []);

  return (
    <div
      ref={wrapRef}
      className={cn("relative select-none rounded-xl overflow-hidden border border-border bg-surface-sunken touch-none", className)}
      onPointerDown={(e) => {
        draggingRef.current = true;
        e.currentTarget.setPointerCapture(e.pointerId);
        updateFromClientX(e.clientX);
      }}
      onPointerMove={(e) => {
        if (draggingRef.current) updateFromClientX(e.clientX);
      }}
      onPointerUp={() => {
        draggingRef.current = false;
      }}
    >
      <img src={beforeUrl} alt={beforeLabel} className="block w-full h-auto pointer-events-none" draggable={false} />
      <div className="absolute inset-0 overflow-hidden bg-surface-sunken pointer-events-none" style={{ clipPath: `inset(0 ${100 - pct}% 0 0)` }}>
        <img src={afterUrl} alt={afterLabel} className="w-full h-full object-contain pointer-events-none" draggable={false} />
      </div>
      <div className="absolute inset-y-0 pointer-events-none" style={{ left: `${pct}%` }}>
        <div className="h-full w-0.5 -translate-x-1/2 bg-white/90 shadow-[0_0_6px_rgba(0,0,0,0.4)]" />
        <div className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 h-7 w-7 rounded-full bg-white/95 shadow-md flex items-center justify-center text-[10px] text-foreground font-semibold">
          ⇔
        </div>
      </div>
      <span className="absolute left-2 top-2 rounded-md bg-black/55 px-1.5 py-0.5 text-[10px] text-white pointer-events-none">{afterLabel}</span>
      <span className="absolute right-2 top-2 rounded-md bg-black/55 px-1.5 py-0.5 text-[10px] text-white pointer-events-none">{beforeLabel}</span>
    </div>
  );
}
