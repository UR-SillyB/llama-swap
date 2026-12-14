import { useMemo, useState } from "react";
import {
  CloudUpload,
  Download,
  Images,
  RefreshCw,
  Search,
  Trash2,
  WandSparkles,
  X,
  ZoomIn,
} from "lucide-react";
import { cn, formatBytes } from "@/lib/format";
import { studioApi } from "@/lib/api";
import { usePlatformStore } from "@/stores/platform";
import type { HistoryItem } from "./studioTypes";
import { gwFileUrl } from "./studioTypes";

const VIDEO_EXTS = ["mp4", "webm", "mov", "mkv", "avi", "m4v"];

type TypeFilter = "all" | "image" | "video";

function isVideo(item: HistoryItem): boolean {
  const ext = (item.filename.split(".").pop() ?? "").toLowerCase();
  return VIDEO_EXTS.includes(ext) || item.kind === "video";
}

function downloadHref(item: HistoryItem): string {
  const base = gwFileUrl(item.url);
  return base.includes("?") ? `${base}&download=1` : `${base}?download=1`;
}

interface GalleryViewProps {
  items: HistoryItem[];
  loading: boolean;
  onRefresh: () => void;
  onSendTo: (item: HistoryItem, target: "edit" | "upscale" | "remove") => void;
}

export function GalleryView({ items, loading, onRefresh, onSendTo }: GalleryViewProps) {
  const pushToast = usePlatformStore((s) => s.pushToast);
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState<TypeFilter>("all");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [syncing, setSyncing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [lightbox, setLightbox] = useState<HistoryItem | null>(null);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((it) => {
      if (typeFilter === "image" && isVideo(it)) return false;
      if (typeFilter === "video" && !isVideo(it)) return false;
      if (q && !it.filename.toLowerCase().includes(q) && !(it.subfolder ?? "").toLowerCase().includes(q)) return false;
      return true;
    });
  }, [items, search, typeFilter]);

  const toggle = (rel: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(rel)) next.delete(rel);
      else next.add(rel);
      return next;
    });
  };

  const batchDelete = async () => {
    if (selected.size === 0) return;
    setDeleting(true);
    try {
      const res = await studioApi.deleteHistoryBatch(Array.from(selected));
      const count = res.count ?? 0;
      if (count === 0 && res.failed?.length) {
        pushToast({ type: "error", title: "删除失败", description: res.failed[0].detail });
      } else {
        pushToast({ type: "success", title: `已删除 ${count} 个文件` });
        setSelected(new Set());
        onRefresh();
      }
    } catch (err) {
      pushToast({ type: "error", title: "批量删除失败", description: (err as Error).message });
    } finally {
      setDeleting(false);
    }
  };

  const deleteOne = async (item: HistoryItem) => {
    if (deleting) return;
    setDeleting(true);
    try {
      await studioApi.deleteHistoryItem(item.rel);
      setSelected((prev) => {
        if (!prev.has(item.rel)) return prev;
        const next = new Set(prev);
        next.delete(item.rel);
        return next;
      });
      if (lightbox?.rel === item.rel) setLightbox(null);
      pushToast({ type: "success", title: "已删除", description: item.filename });
      onRefresh();
    } catch (err) {
      pushToast({ type: "error", title: "删除失败", description: (err as Error).message });
    } finally {
      setDeleting(false);
    }
  };

  const syncOss = async () => {
    setSyncing(true);
    try {
      const res = await studioApi.syncOss(80);
      pushToast({ type: "success", title: "OSS 同步已触发", description: `已调度 ${res.scheduled ?? 0} 个文件` });
      onRefresh();
    } catch (err) {
      pushToast({ type: "error", title: "OSS 同步失败", description: (err as Error).message });
    } finally {
      setSyncing(false);
    }
  };

  return (
    <div className="flex flex-col gap-3 min-w-0 flex-1">
      <div className="flex items-center gap-2 flex-wrap">
        <div className="relative">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-subtle-foreground" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="搜索文件名..."
            className="w-52 rounded-lg border border-border bg-card pl-8 pr-3 py-1.5 text-[13px] placeholder:text-placeholder focus:outline-none focus:ring-2 focus:ring-ring/40"
          />
        </div>
        {(["all", "image", "video"] as TypeFilter[]).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setTypeFilter(t)}
            className={cn(
              "rounded-lg px-2.5 py-1 text-[12px] border transition-colors",
              typeFilter === t ? "bg-primary text-primary-foreground border-primary" : "border-border text-muted-foreground hover:text-foreground",
            )}
          >
            {t === "all" ? "全部" : t === "image" ? "图片" : "视频"}
          </button>
        ))}
        <div className="ml-auto flex items-center gap-2">
          {selected.size > 0 && (
            <button
              type="button"
              onClick={batchDelete}
              disabled={deleting}
              className="flex items-center gap-1.5 rounded-lg bg-destructive px-2.5 py-1.5 text-[12px] text-white hover:opacity-90 disabled:opacity-50 transition-opacity"
            >
              <Trash2 className="h-3.5 w-3.5" />
              删除所选 ({selected.size})
            </button>
          )}
          <button
            type="button"
            onClick={syncOss}
            disabled={syncing}
            className="flex items-center gap-1.5 rounded-lg border border-border bg-card px-2.5 py-1.5 text-[12px] text-muted-foreground hover:text-foreground transition-colors disabled:opacity-50"
          >
            <CloudUpload className="h-3.5 w-3.5" />
            {syncing ? "同步中..." : "OSS 同步"}
          </button>
          <button
            type="button"
            onClick={onRefresh}
            className="rounded-lg border border-border bg-card p-1.5 text-muted-foreground hover:text-foreground transition-colors"
            aria-label="刷新作品库"
          >
            <RefreshCw className={cn("h-3.5 w-3.5", loading && "animate-spin")} />
          </button>
        </div>
      </div>

      {visible.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-2 py-24 text-subtle-foreground">
          <Images className="h-8 w-8" />
          <p className="text-[13px]">暂无作品，先去工坊生成一张吧</p>
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5 gap-3">
          {visible.map((item) => {
            const video = isVideo(item);
            const checked = selected.has(item.rel);
            return (
              <div
                key={item.rel}
                className={cn(
                  "group relative rounded-xl border overflow-hidden bg-card transition-colors",
                  checked ? "border-primary ring-2 ring-ring/30" : "border-border hover:border-border-strong",
                )}
              >
                <button type="button" className="block w-full" onClick={() => setLightbox(item)}>
                  {video ? (
                    <div className="aspect-square flex items-center justify-center bg-surface-sunken">
                      <ZoomIn className="h-6 w-6 text-subtle-foreground" />
                      <span className="sr-only">视频</span>
                    </div>
                  ) : (
                    <img
                      src={gwFileUrl(item.thumb_url)}
                      alt={item.filename}
                      loading="lazy"
                      className="aspect-square w-full object-cover"
                    />
                  )}
                </button>
                <label className="absolute left-2 top-2 flex h-5 w-5 cursor-pointer items-center justify-center rounded-md bg-black/45 backdrop-blur-xs">
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggle(item.rel)}
                    className="h-3.5 w-3.5 accent-[var(--primary)]"
                    aria-label={`选择 ${item.filename}`}
                  />
                </label>
                <div className="px-2 py-1.5">
                  <p className="text-[11px] truncate" title={item.filename}>{item.filename}</p>
                  <p className="text-[10px] text-subtle-foreground tabular-nums">{formatBytes(item.size)}</p>
                </div>
                <div className="absolute bottom-9 right-1.5 hidden group-hover:flex items-center gap-1">
                  <a
                    href={downloadHref(item)}
                    className="rounded-md bg-black/55 p-1.5 text-white hover:bg-black/75 transition-colors"
                    title="下载原图"
                  >
                    <Download className="h-3.5 w-3.5" />
                  </a>
                  {!video && (
                    <>
                      <button type="button" onClick={() => onSendTo(item, "edit")} className="rounded-md bg-black/55 p-1.5 text-white hover:bg-black/75 transition-colors" title="发送到修图">
                        <WandSparkles className="h-3.5 w-3.5" />
                      </button>
                      <button type="button" onClick={() => onSendTo(item, "upscale")} className="rounded-md bg-black/55 p-1.5 text-white hover:bg-black/75 transition-colors cursor-pointer" title="发送到放大">
                        <ZoomIn className="h-3.5 w-3.5" />
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    disabled={deleting}
                    onClick={(e) => {
                      e.stopPropagation();
                      void deleteOne(item);
                    }}
                    className="rounded-md bg-black/55 p-1.5 text-white hover:bg-destructive transition-colors cursor-pointer disabled:opacity-50"
                    title="删除"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {lightbox && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog">
          <div className="absolute inset-0 bg-black/70" onClick={() => setLightbox(null)} />
          <div className="relative max-w-4xl max-h-[88vh] w-full flex flex-col gap-2">
            <div className="flex items-center gap-2 text-white">
              <span className="text-[13px] font-medium truncate">{lightbox.filename}</span>
              <span className="text-[11px] opacity-70 tabular-nums">{formatBytes(lightbox.size)}</span>
              <div className="ml-auto flex items-center gap-1.5">
                {!isVideo(lightbox) && (
                  <>
                    <button type="button" onClick={() => { onSendTo(lightbox, "edit"); setLightbox(null); }} className="rounded-lg bg-white/15 px-2.5 py-1 text-[12px] hover:bg-white/25 transition-colors">
                      发送到修图
                    </button>
                    <button type="button" onClick={() => { onSendTo(lightbox, "upscale"); setLightbox(null); }} className="rounded-lg bg-white/15 px-2.5 py-1 text-[12px] hover:bg-white/25 transition-colors">
                      发送到放大
                    </button>
                  </>
                )}
                <a href={downloadHref(lightbox)} className="rounded-lg bg-white/15 p-1.5 hover:bg-white/25 transition-colors" title="下载原图">
                  <Download className="h-4 w-4 text-white" />
                </a>
                <button
                  type="button"
                  disabled={deleting}
                  onClick={() => void deleteOne(lightbox)}
                  className="rounded-lg bg-white/15 p-1.5 hover:bg-destructive transition-colors cursor-pointer disabled:opacity-50"
                  title="删除"
                >
                  <Trash2 className="h-4 w-4 text-white" />
                </button>
                <button type="button" onClick={() => setLightbox(null)} className="rounded-lg bg-white/15 p-1.5 hover:bg-white/25 transition-colors cursor-pointer" aria-label="关闭">
                  <X className="h-4 w-4 text-white" />
                </button>
              </div>
            </div>
            {isVideo(lightbox) ? (
              <video src={gwFileUrl(lightbox.url)} controls autoPlay className="max-h-[76vh] w-full rounded-xl bg-black" />
            ) : (
              <img src={gwFileUrl(lightbox.preview_url)} alt={lightbox.filename} className="max-h-[76vh] w-full object-contain rounded-xl bg-black/40" />
            )}
          </div>
        </div>
      )}
    </div>
  );
}