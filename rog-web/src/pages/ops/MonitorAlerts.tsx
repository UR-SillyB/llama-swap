import { useCallback, useEffect, useState } from "react";
import { Bell, RefreshCw } from "lucide-react";
import { swapApi } from "@/lib/api";
import { cn, formatClock, formatRelativeTime } from "@/lib/format";
import type { AlertsResponse, OpsEvent } from "@/lib/types";
import { EmptyState, SectionCard } from "./opsUi";

function severityTone(severity: string): string {
  const s = severity.toLowerCase();
  if (s.includes("crit") || s.includes("error") || s.includes("fatal")) return "bg-destructive/10 text-destructive-fg";
  if (s.includes("warn")) return "bg-warning/10 text-warning-fg";
  if (s.includes("info")) return "bg-info/10 text-info-fg";
  return "bg-muted text-muted-foreground";
}

function dotTone(severity: string): string {
  const s = severity.toLowerCase();
  if (s.includes("crit") || s.includes("error") || s.includes("fatal")) return "bg-destructive";
  if (s.includes("warn")) return "bg-warning";
  return "bg-info";
}

export function MonitorAlerts() {
  const [alerts, setAlerts] = useState<AlertsResponse | null>(null);
  const [events, setEvents] = useState<OpsEvent[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    const [a, e] = await Promise.allSettled([swapApi.getAlerts(), swapApi.getOpsEvents(100)]);
    if (a.status === "fulfilled") setAlerts(a.value);
    if (e.status === "fulfilled") setEvents(e.value.events);
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
      <SectionCard
        className="xl:col-span-7"
        title={
          <span className="inline-flex items-center gap-2">
            <Bell className="h-4 w-4 text-info" /> 告警规则
            {alerts?.active_count ? (
              <span className="rounded-md bg-destructive/10 px-1.5 py-0.5 text-[11px] text-destructive-fg tabular-nums">
                {alerts.active_count} 条触发中
              </span>
            ) : null}
          </span>
        }
        action={
          <button
            type="button"
            onClick={() => void load()}
            className="inline-flex items-center gap-1 rounded-md border border-border px-2 py-1 text-[11px] text-muted-foreground transition-colors hover:text-foreground cursor-pointer"
          >
            <RefreshCw className={cn("h-3 w-3", loading && "animate-spin")} /> 刷新
          </button>
        }
      >
        {!alerts ? (
          <div className="p-4">
            <EmptyState>{loading ? "加载中…" : "告警服务不可用"}</EmptyState>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-xs">
              <thead>
                <tr className="border-b border-border text-left text-subtle-foreground">
                  <th className="px-4 py-2 font-medium">规则</th>
                  <th className="px-2 py-2 font-medium">条件</th>
                  <th className="px-2 py-2 font-medium">级别</th>
                  <th className="px-2 py-2 font-medium">当前值</th>
                  <th className="px-4 py-2 font-medium">状态</th>
                </tr>
              </thead>
              <tbody>
                {alerts.rules.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-subtle-foreground">
                      {alerts.enabled ? "未配置告警规则" : "告警功能未启用"}
                    </td>
                  </tr>
                ) : (
                  alerts.rules.map((r) => (
                    <tr key={r.name} className="border-b border-border/60 last:border-0 hover:bg-accent/40 transition-colors">
                      <td className="px-4 py-2.5">
                        <div className="font-medium">{r.name}</div>
                        <div className="mt-0.5 max-w-[260px] truncate text-[11px] text-subtle-foreground" title={r.message}>
                          {r.message}
                        </div>
                      </td>
                      <td className="px-2 py-2.5 tabular-nums text-muted-foreground">
                        {r.metric} {r.op} {r.threshold}
                        <span className="text-subtle-foreground"> · 持续 {r.for_seconds}s</span>
                      </td>
                      <td className="px-2 py-2.5">
                        <span className={cn("rounded-md px-1.5 py-0.5 text-[11px] font-medium", severityTone(r.severity))}>
                          {r.severity}
                        </span>
                      </td>
                      <td className="px-2 py-2.5 tabular-nums text-muted-foreground">{r.value !== undefined ? r.value.toFixed(2) : "—"}</td>
                      <td className="px-4 py-2.5">
                        {r.active ? (
                          <span className="inline-flex items-center gap-1 text-destructive-fg">
                            <span className="relative flex h-1.5 w-1.5">
                              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-destructive opacity-60" />
                              <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-destructive" />
                            </span>
                            触发 {r.firing_since ? formatRelativeTime(r.firing_since) : ""}
                          </span>
                        ) : (
                          <span className="text-subtle-foreground">正常</span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}
      </SectionCard>

      <SectionCard className="xl:col-span-5" title="运维事件时间线" bodyClassName="p-4">
        {events.length === 0 ? (
          <EmptyState>{loading ? "加载中…" : "暂无运维事件"}</EmptyState>
        ) : (
          <ol className="relative flex flex-col gap-3 border-l border-border pl-4">
            {events.map((ev) => (
              <li key={ev.id} className="relative text-xs">
                <span className={cn("absolute -left-[21px] top-1 h-2 w-2 rounded-full", dotTone(ev.severity))} />
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{ev.event_type}</span>
                  {ev.model ? <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">{ev.model}</span> : null}
                  <span className="ml-auto text-[11px] text-subtle-foreground tabular-nums">{formatClock(ev.timestamp)}</span>
                </div>
                {ev.detail ? <div className="mt-0.5 break-words text-muted-foreground">{ev.detail}</div> : null}
              </li>
            ))}
          </ol>
        )}
      </SectionCard>
    </div>
  );
}