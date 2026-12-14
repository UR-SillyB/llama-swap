import { useRef, useState, type RefObject } from "react";
import {
  ArrowLeftRight,
  Download,
  Eraser,
  Film,
  Image as ImageIcon,
  Loader2,
  Trash2,
  Upload,
  WandSparkles,
  ZoomIn,
} from "lucide-react";
import { cn } from "@/lib/format";
import type { HistoryItem, MediaItem, ModeOption, StudioJob } from "./studioTypes";
import { gwFileUrl } from "./studioTypes";
import { CompareSlider, MaskCanvas, type MaskCanvasHandle } from "./MaskCanvas";

export interface SourceImage {
  file?: File | null;
  rel?: string | null;
  url: string;
  name: string;
}

const STAGE_TEXT: Record<string, string> = {
  queued: "排队中 · 正在唤醒 ComfyUI...",
  submitting: "正在提交工作流...",
  uploading: "正在上传素材到引擎...",
  running: "执行节点中...",
};

interface StudioCanvasProps {
  modeId: string;
  modeOptions: ModeOption[];
  onModeChange: (id: string) => void;
  needsImage: boolean;
  needsVideo: boolean;
  needsMask: boolean;
  compare: boolean;
  activeJob: StudioJob | null;
  results: MediaItem[];
  jobError: string | null;
  source: SourceImage | null;
  sourceVideo: File | null;
  onPickImage: (file: File) => void;
  onPickVideo: (file: File) => void;
  onPickMany: (files: File[]) => void;
  maskRef: RefObject<MaskCanvasHandle | null>;
  filmstrip: HistoryItem[];
  onFilmstripSelect: (item: HistoryItem) => void;
  onClear: () => void;
  onRepaintMask?: () => void;
  onSendTo: (target: "edit" | "upscale" | "remove") => void;
  onDownload: (item: MediaItem) => void;
}

export function StudioCanvas(props: StudioCanvasProps) {
  const { needsImage, needsVideo, needsMask, activeJob, results } = props;
  const [compareOn, setCompareOn] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const running = Boolean(activeJob);
  const maskMode = needsMask && Boolean(props.source);
  const isConvert = props.modeId === "convert";
  const multiOutput = results.length > 1 || props.modeId === "arena";
  const firstResult = results[0];
  const firstIsVideo = Boolean(firstResult?.kind === "video" || /\.(mp4|webm|mov|mkv)$/i.test(firstResult?.filename ?? ""));

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    if (running) return;
    const files = Array.from(e.dataTransfer.files);
    if (isConvert) props.onPickMany(files.filter((f) => f.type.startsWith("image/")));
    else selectFile(files);
  };

  const selectFile = (files: File[]) => {
    if (!needsVideo && !needsImage) return;
    const file = files.find((f) => f.type.startsWith(needsVideo ? "video/" : "image/"));
    if (!file) return;
    setCompareOn(false);
    if (needsVideo) props.onPickVideo(file);
    else props.onPickImage(file);
  };

  return (
    <div className="flex flex-col gap-3 min-w-0 flex-1">
      {/* Mode Pill Bar */}
      <div className="flex items-center gap-1.5 flex-wrap">
        {props.modeOptions.map((opt) => (
          <button
            key={opt.id}
            type="button"
            onClick={() => props.onModeChange(opt.id)}
            className={cn(
              "rounded-full px-3 py-1.5 text-[12px] border transition-colors whitespace-nowrap",
              props.modeId === opt.id
                ? "bg-primary text-primary-foreground border-primary font-medium"
                : "border-border bg-card text-muted-foreground hover:text-foreground",
            )}
          >
            {opt.label}
          </button>
        ))}
      </div>

      {/* Main Stage */}
      <div
        className={cn(
          "relative flex-1 min-h-[380px] rounded-2xl border bg-card overflow-hidden flex flex-col",
          dragOver ? "border-primary ring-2 ring-ring/30" : "border-border",
        )}
        onDragOver={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={onDrop}
      >
        {running && activeJob ? (
          <ProgressCard job={activeJob} />
        ) : results.length > 0 && firstResult ? (
          <div className="flex-1 flex flex-col p-3 gap-3 min-h-0 overflow-y-auto">
            {props.jobError && (
              <p className="rounded-lg bg-destructive/10 border border-destructive/30 px-3 py-2 text-[12px] text-destructive-fg">
                {props.jobError}
              </p>
            )}
            {compareOn && props.compare && props.source && !firstIsVideo && !multiOutput ? (
              <CompareSlider
                beforeUrl={props.source.url}
                afterUrl={mediaPreviewUrl(firstResult)}
                className="w-full"
              />
            ) : firstIsVideo ? (
              <video src={mediaPreviewUrl(firstResult)} controls className="w-full max-h-[60vh] rounded-xl bg-black mx-auto" />
            ) : multiOutput ? (
              <div className="grid grid-cols-2 gap-2">
                {results.filter((r) => !r.error).map((r, i) => (
                  <img key={i} src={mediaPreviewUrl(r)} alt={r.filename ?? `结果 ${i + 1}`} className="w-full rounded-xl object-contain bg-surface-sunken max-h-[52vh]" />
                ))}
              </div>
            ) : (
              <img src={mediaPreviewUrl(firstResult)} alt={firstResult.filename ?? "生成结果"} className="w-full max-h-[62vh] object-contain rounded-xl mx-auto" />
            )}
            <div className="sticky bottom-0 flex items-center gap-1.5 flex-wrap rounded-xl border border-border bg-card/95 backdrop-blur px-2.5 py-2 shadow-sm">
              {props.compare && props.source && !firstIsVideo && !multiOutput && (
                <ToolButton onClick={() => setCompareOn((v) => !v)} active={compareOn}>
                  <ArrowLeftRight className="h-3.5 w-3.5" />
                  对比原图
                </ToolButton>
              )}
              {needsMask && props.source && props.onRepaintMask && (
                <ToolButton onClick={props.onRepaintMask}>
                  <Eraser className="h-3.5 w-3.5" />
                  重新涂抹
                </ToolButton>
              )}
              <ToolButton onClick={() => props.onDownload(firstResult)}>
                <Download className="h-3.5 w-3.5" />
                下载原图
              </ToolButton>
              <ToolButton onClick={() => props.onSendTo("edit")}>
                <WandSparkles className="h-3.5 w-3.5" />
                发送到修图
              </ToolButton>
              <ToolButton onClick={() => props.onSendTo("upscale")}>
                <ZoomIn className="h-3.5 w-3.5" />
                发送到放大
              </ToolButton>
              <ToolButton onClick={() => props.onSendTo("remove")}>
                <Eraser className="h-3.5 w-3.5" />
                发送到消除
              </ToolButton>
              <ToolButton onClick={props.onClear} danger>
                <Trash2 className="h-3.5 w-3.5" />
                清空画布
              </ToolButton>
            </div>
          </div>
        ) : maskMode ? (
          <div className="flex-1 p-3 min-h-0 overflow-y-auto">
            <MaskCanvas ref={props.maskRef} srcUrl={props.source!.url} tone={props.modeId === "remove" ? "red" : "indigo"} />
            <div className="mt-2 text-center">
              <label className="inline-flex items-center gap-1.5 rounded-lg border border-border px-2.5 py-1 text-[11px] text-muted-foreground hover:text-foreground cursor-pointer transition-colors">
                <Upload className="h-3 w-3" />
                重新选择原图
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) props.onPickImage(f);
                    e.target.value = "";
                  }}
                />
              </label>
            </div>
          </div>
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center gap-3 p-6 text-center">
            <div className="h-12 w-12 rounded-2xl bg-primary/10 text-primary flex items-center justify-center">
              {needsVideo ? <Film className="h-6 w-6" /> : <ImageIcon className="h-6 w-6" />}
            </div>
            {needsImage && props.source && !isConvert ? (
              <img src={props.source.url} alt={props.source.name} className="max-h-[42vh] max-w-full object-contain rounded-xl" />
            ) : !needsImage && !needsVideo && !isConvert ? (
              <p className="text-[13px] text-muted-foreground max-w-sm">
                填写右侧参数后点击「开始生成」。
              </p>
            ) : (
              <p className="text-[13px] text-muted-foreground">
                {isConvert
                  ? "拖入多张图片，或点击选择文件进行批量转换"
                  : needsVideo
                    ? "拖入视频文件，或点击选择视频"
                    : "拖入图片，或点击选择图片"}
              </p>
            )}
            {(needsImage || needsVideo || isConvert) && <button
              type="button"
              onClick={() => inputRef.current?.click()}
              className="flex items-center gap-1.5 rounded-lg bg-primary px-3.5 py-2 text-[13px] font-medium text-primary-foreground hover:bg-primary-hover transition-colors"
            >
              <Upload className="h-4 w-4" />
              {needsVideo ? (props.sourceVideo ? "更换视频" : "上传视频") : (props.source ? "更换原图" : "上传图片")}
            </button>}
            <input
              ref={inputRef}
              type="file"
              className="hidden"
              accept={needsVideo ? "video/*" : "image/*"}
              multiple={isConvert}
              onChange={(e) => {
                const files = Array.from(e.target.files ?? []);
                if (files.length === 0) return;
                if (isConvert) props.onPickMany(files);
                else selectFile(files);
                e.target.value = "";
              }}
            />
            {props.sourceVideo && (
              <p className="text-[12px] text-success-fg flex items-center gap-1.5">
                <Film className="h-3.5 w-3.5" />
                已选择视频：{props.sourceVideo.name}
              </p>
            )}
          </div>
        )}
      </div>

      {/* Recent Outputs Filmstrip */}
      {props.filmstrip.length > 0 && (
        <div className="shrink-0">
          <p className="text-[11px] text-subtle-foreground mb-1.5">最近产出</p>
          <div className="flex gap-2 overflow-x-auto pb-1">
            {props.filmstrip.slice(0, 10).map((item) => (
              <button
                key={item.rel}
                type="button"
                onClick={() => props.onFilmstripSelect(item)}
                className="shrink-0 group relative h-16 w-16 rounded-lg overflow-hidden border border-border hover:border-primary transition-colors"
                title={item.filename}
              >
                <img src={gwFileUrl(item.thumb_url)} alt={item.filename} loading="lazy" className="h-full w-full object-cover" />
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function mediaPreviewUrl(item: MediaItem): string {
  return gwFileUrl(item.preview_url ?? item.file_url ?? item.url ?? item.rel);
}

function ProgressCard({ job }: { job: StudioJob }) {
  return (
    <div className="flex-1 flex flex-col items-center justify-center gap-3 p-6">
      <Loader2 className="h-8 w-8 text-primary animate-spin" />
      <p className="text-[14px] font-medium">{STAGE_TEXT[job.status] ?? "处理中..."}</p>
      <div className="w-64 h-1.5 rounded-full bg-muted overflow-hidden">
        <div className="h-full w-1/3 rounded-full bg-primary animate-[pulse_1.2s_ease-in-out_infinite]" style={{ transform: "translateX(var(--x, 0))" }} />
      </div>
      <p className="text-[12px] text-subtle-foreground tabular-nums">已耗时 {Math.round(job.elapsed_sec ?? 0)} 秒{job.model ? ` · ${job.model}` : ""}</p>
    </div>
  );
}

function ToolButton({ children, onClick, active, danger }: { children: React.ReactNode; onClick: () => void; active?: boolean; danger?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[12px] border transition-colors",
        active
          ? "bg-primary text-primary-foreground border-primary"
          : danger
            ? "border-border text-muted-foreground hover:text-destructive hover:border-destructive/40"
            : "border-border text-muted-foreground hover:text-foreground",
      )}
    >
      {children}
    </button>
  );
}
