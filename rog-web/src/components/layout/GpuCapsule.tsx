import { useEffect, useRef, useState } from "react";
import { Cpu, Power, RefreshCw, Square, Zap } from "lucide-react";
import { usePlatformStore } from "@/stores/platform";
import { formatGiB } from "@/lib/gpuFilter";
import { cn } from "@/lib/format";

export function GpuCapsule() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  const models = usePlatformStore((s) => s.models);
  const gpuSummary = usePlatformStore((s) => s.gpuSummary);
  const sysSummary = usePlatformStore((s) => s.sysSummary);
  const connectionState = usePlatformStore((s) => s.connectionState);
  const unloadModel = usePlatformStore((s) => s.unloadModel);
  const unloadAllModels = usePlatformStore((s) => s.unloadAllModels);
  const refreshTelemetry = usePlatformStore((s) => s.refreshTelemetry);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const activeModels = models.filter((m) => m.state === "ready" || m.state === "starting");
  const vramPct = gpuSummary?.memPercent ?? 0;
  const dotTone =
    connectionState !== "connected"
      ? "bg-muted-foreground"
      : vramPct >= 88
        ? "bg-destructive"
        : vramPct >= 70
          ? "bg-warning"
          : "bg-success";

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={cn(
          "inline-flex items-center gap-2 h-8 px-2.5 rounded-full border border-border bg-card/80 hover:bg-accent/70 text-xs font-medium transition-colors cursor-pointer",
          open && "ring-2 ring-ring/30 border-border-strong",
        )}
        title="显存与内存状态 · 点击管理运行中模型"
      >
        <span className={cn("h-2 w-2 rounded-full shrink-0", dotTone)} />
        <span className="hidden sm:inline text-muted-foreground font-normal">
          {gpuSummary?.label ?? "GPU"}
        </span>
        <span className="font-mono tabular-nums text-foreground">
          {gpuSummary ? `${formatGiB(gpuSummary.used)}/${formatGiB(gpuSummary.total)}G` : "—"}
        </span>
        {activeModels.length > 0 && (
          <span className="hidden md:inline-flex items-center px-1.5 py-0.5 rounded-full bg-primary/10 text-primary text-[10px] font-semibold tabular-nums">
            {activeModels.length} 运行
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 mt-2 w-80 rounded-xl border border-border bg-popover text-popover-foreground shadow-lg p-3.5 z-50">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <Zap className="h-3.5 w-3.5 text-primary" />
              <span className="text-xs font-semibold">实时算力与显存状态</span>
            </div>
            <button
              type="button"
              onClick={() => void refreshTelemetry()}
              className="p-1 rounded-md text-muted-foreground hover:text-foreground hover:bg-accent transition-colors cursor-pointer"
              title="立即刷新"
            >
              <RefreshCw className="h-3.5 w-3.5" />
            </button>
          </div>

          {/* Discrete GPU VRAM */}
          <div className="rounded-lg bg-surface-sunken border border-border/70 p-2.5 mb-2.5">
            <div className="flex items-center justify-between text-xs mb-1.5">
              <span className="font-medium text-foreground">
                {gpuSummary?.label ? `${gpuSummary.label} 显存` : "显存"}
              </span>
              <span className="font-mono tabular-nums text-muted-foreground">
                {gpuSummary
                  ? `${formatGiB(gpuSummary.used)} / ${formatGiB(gpuSummary.total)} GiB (${Math.round(vramPct)}%)`
                  : "暂无读数"}
              </span>
            </div>
            <div className="h-1.5 rounded-full bg-muted overflow-hidden">
              <div
                className={cn(
                  "h-full rounded-full transition-all duration-300",
                  vramPct >= 88 ? "bg-destructive" : vramPct >= 70 ? "bg-warning" : "bg-primary",
                )}
                style={{ width: `${Math.min(100, Math.max(0, vramPct))}%` }}
              />
            </div>
            <div className="flex items-center justify-between mt-1.5 text-[11px] text-subtle-foreground font-mono tabular-nums">
              <span>GPU 利用率 {gpuSummary?.util !== undefined ? `${Math.round(gpuSummary.util)}%` : "—"}</span>
              <span>
                {gpuSummary?.temp !== undefined ? `${Math.round(gpuSummary.temp)}°C` : "—"}
                {gpuSummary?.power !== undefined ? ` · ${Math.round(gpuSummary.power)}W` : ""}
              </span>
            </div>
          </div>

          {/* Separated System RAM & CPU */}
          <div className="rounded-lg bg-surface-sunken border border-border/70 p-2.5 mb-3">
            <div className="flex items-center justify-between text-xs mb-1.5">
              <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
                <Cpu className="h-3.5 w-3.5 text-chart-2" />
                系统内存 & CPU
              </span>
              <span className="font-mono tabular-nums text-muted-foreground">
                {sysSummary.total
                  ? `${formatGiB(sysSummary.used)} / ${formatGiB(sysSummary.total)} GiB`
                  : "—"}
              </span>
            </div>
            <div className="h-1.5 rounded-full bg-muted overflow-hidden">
              <div
                className="h-full rounded-full bg-chart-2 transition-all duration-300"
                style={{ width: `${Math.min(100, Math.max(0, sysSummary.memPercent ?? 0))}%` }}
              />
            </div>
            <div className="flex items-center justify-between mt-1.5 text-[11px] text-subtle-foreground font-mono tabular-nums">
              <span>CPU {sysSummary.cpu !== undefined ? `${sysSummary.cpu.toFixed(1)}%` : "—"}</span>
              <span>Load {sysSummary.load1m !== undefined ? sysSummary.load1m.toFixed(2) : "—"}</span>
            </div>
          </div>

          {/* Active models */}
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-[11px] font-medium text-muted-foreground">
              活跃模型 ({activeModels.length})
            </span>
            {activeModels.length > 0 && (
              <button
                type="button"
                onClick={() => void unloadAllModels()}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-destructive-fg hover:underline cursor-pointer"
              >
                <Power className="h-3 w-3" />
                一键全部释放
              </button>
            )}
          </div>

          {activeModels.length === 0 ? (
            <div className="text-xs text-subtle-foreground py-3 text-center rounded-lg border border-dashed border-border">
              暂无运行中的模型
            </div>
          ) : (
            <div className="space-y-1 max-h-48 overflow-y-auto pr-0.5">
              {activeModels.map((m) => (
                <div
                  key={m.id}
                  className="flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg hover:bg-accent/60 transition-colors"
                >
                  <div className="min-w-0 flex items-center gap-2">
                    <span
                      className={cn(
                        "h-1.5 w-1.5 rounded-full shrink-0",
                        m.state === "ready" ? "bg-success" : "bg-warning animate-pulse",
                      )}
                    />
                    <span className="text-xs font-mono truncate text-foreground" title={m.id}>
                      {m.id}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => void unloadModel(m.id)}
                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] text-muted-foreground hover:text-destructive-fg hover:bg-destructive/10 shrink-0 transition-colors cursor-pointer"
                    title={`卸载 ${m.id}`}
                  >
                    <Square className="h-2.5 w-2.5" />
                    卸载
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
