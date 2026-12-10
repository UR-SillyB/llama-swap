import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, Timer, X } from "lucide-react";
import { swapApi } from "@/lib/api";
import { cn, formatClock, formatCompact, formatDurationMs, formatDurationZh } from "@/lib/format";
import { usePlatformStore } from "@/stores/platform";
import type { ActivityLogEntry } from "@/lib/types";
import { EmptyState, SectionCard, StatusPill, Th } from "./opsUi";

export function LiveRequestsCard({ recent }: { recent: ActivityLogEntry[] }) {
  const inflight = usePlatformStore((s) => s.inflight);
  const pushToast = usePlatformStore((s) => s.pushToast);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (inflight.length === 0) return;
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [inflight.length]);

  const cancelInflight = async (id: string) => {
    try {
      await swapApi.cancelInflight(id);
    } catch (err) {
      pushToast({ type: "error", title: "取消请求失败", description: (err as Error).message });
    }
  };

  return (
    <SectionCard
      title="实时请求与近期记录"
      action={
        <Link to="/ops/activity" className="inline-flex items-center gap-1 text-xs text-link hover:underline">
          查看完整请求日志 <ArrowRight className="h-3 w-3" />
        </Link>
      }
    >
      {inflight.length > 0 && (
        <div className="border-b border-border bg-surface-sunken/60 px-4 py-2.5">
          <div className="mb-1.5 text-[11px] font-medium text-muted-foreground">进行中 · {inflight.length}</div>
          <div className="flex flex-col gap-1.5">
            {inflight.slice(0, 6).map((r) => {
              const deltaMs = r.client_received_at_ms ? Math.max(0, now - r.client_received_at_ms) : 0;
              const elapsedMs = Math.max(0, (r.elapsed_ms ?? 0) + deltaMs);
              return (
                <div key={r.id} className="flex items-center gap-2 rounded-lg border border-border bg-card px-2.5 py-1.5 text-xs">
                  <span className="relative flex h-2 w-2 shrink-0">
                    <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-info opacity-60" />
                    <span className="relative inline-flex h-2 w-2 rounded-full bg-info" />
                  </span>
                  <span className="font-medium">{r.model || "—"}</span>
                  <span className="min-w-0 flex-1 truncate text-subtle-foreground" title={r.req_path}>
                    {r.req_path}
                  </span>
                  <span className="inline-flex items-center gap-1 text-muted-foreground tabular-nums">
                    <Timer className="h-3 w-3" />
                    已持续 {formatDurationZh(elapsedMs)}
                  </span>
                  <button
                    type="button"
                    onClick={() => void cancelInflight(r.id)}
                    className="rounded-md border border-border p-1 text-muted-foreground transition-colors hover:border-destructive hover:text-destructive-fg cursor-pointer"
                    title="取消请求"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {recent.length === 0 ? (
        <div className="p-4">
          <EmptyState>暂无请求记录</EmptyState>
        </div>
      ) : (
        <table className="w-full text-xs">
          <thead>
            <tr className="border-b border-border text-subtle-foreground">
              <Th className="px-4">时间</Th>
              <Th>模型</Th>
              <Th>状态</Th>
              <Th className="text-right">输入 / 输出</Th>
              <Th className="text-right">Prefill</Th>
              <Th className="text-right">生成速度</Th>
              <Th className="px-4 text-right">耗时</Th>
            </tr>
          </thead>
          <tbody>
            {recent.slice(0, 8).map((e) => (
              <tr key={e.id} className="border-b border-border/60 transition-colors last:border-0 hover:bg-accent/40">
                <td className="px-4 py-2 tabular-nums text-muted-foreground">{formatClock(e.timestamp)}</td>
                <td className="max-w-[160px] truncate px-2 py-2 font-medium" title={e.model}>
                  {e.model || "—"}
                </td>
                <td className="px-2 py-2">
                  <StatusPill code={e.resp_status_code} />
                </td>
                <td className="px-2 py-2 text-right tabular-nums text-muted-foreground">
                  {formatCompact(e.tokens?.input_tokens)} / {formatCompact(e.tokens?.output_tokens)}
                </td>
                <td className="px-2 py-2 text-right tabular-nums text-muted-foreground">
                  {e.tokens?.prompt_per_second ? `${formatCompact(e.tokens.prompt_per_second)}/s` : "—"}
                </td>
                <td className="px-2 py-2 text-right tabular-nums text-muted-foreground">
                  {e.tokens?.tokens_per_second ? `${e.tokens.tokens_per_second.toFixed(1)}/s` : "—"}
                </td>
                <td className={cn("px-4 py-2 text-right tabular-nums text-muted-foreground")}>
                  {formatDurationMs(e.duration_ms)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </SectionCard>
  );
}