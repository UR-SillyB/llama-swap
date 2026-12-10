import { useEffect, useMemo, useState } from "react";
import { swapApi } from "@/lib/api";
import { cn, formatCompact } from "@/lib/format";
import { usePlatformStore } from "@/stores/platform";
import type { ActivityInspectReport, ActivityStatsData } from "@/lib/types";
import { EmptyState, SectionCard, Segmented } from "./opsUi";

const WINDOWS = [
  { key: "24h", label: "24 小时", ms: 24 * 3600_000 },
  { key: "7d", label: "7 天", ms: 7 * 86_400_000 },
  { key: "30d", label: "30 天", ms: 30 * 86_400_000 },
  { key: "all", label: "全部", ms: 0 },
] as const;

type WindowKey = (typeof WINDOWS)[number]["key"];

export function UsageAnalyticsCard() {
  const activityRevision = usePlatformStore((s) => s.activityRevision);
  const [windowKey, setWindowKey] = useState<WindowKey>("24h");
  const [usage, setUsage] = useState<ActivityStatsData | null>(null);
  const [inspect, setInspect] = useState<ActivityInspectReport | null>(null);

  useEffect(() => {
    const win = WINDOWS.find((w) => w.key === windowKey)!;
    const params: Record<string, string> = win.ms
      ? { start: new Date(Date.now() - win.ms).toISOString() }
      : {};
    let dead = false;
    void swapApi.getActivityStats(params).then((d) => !dead && setUsage(d)).catch(() => {});
    void swapApi.getActivityInspect(params).then((d) => !dead && setInspect(d)).catch(() => {});
    return () => {
      dead = true;
    };
  }, [windowKey, activityRevision]);

  const tiles = useMemo(() => {
    const total = (usage?.total_input_tokens ?? 0) + (usage?.total_output_tokens ?? 0);
    const cacheHit =
      usage && usage.total_input_tokens > 0
        ? (usage.total_cache_tokens / usage.total_input_tokens) * 100
        : undefined;
    return [
      ["总请求数", formatCompact(usage?.total_requests)],
      ["总消耗 Token", formatCompact(total)],
      ["输入 / 输出 Token", `${formatCompact(usage?.total_input_tokens)} / ${formatCompact(usage?.total_output_tokens)}`],
      ["KV 缓存命中率", cacheHit !== undefined ? `${cacheHit.toFixed(1)}%` : "—"],
    ] as Array<[string, string]>;
  }, [usage]);

  const topModels = useMemo(() => {
    const list = [...(inspect?.model_summaries ?? [])]
      .map((m) => ({ ...m, total: m.total_input_tokens + m.total_output_tokens }))
      .sort((a, b) => b.total - a.total)
      .slice(0, 6);
    return { list, max: list[0]?.total || 1 };
  }, [inspect]);

  return (
    <SectionCard
      title="用量统计与模型消耗"
      action={
        <Segmented
          options={WINDOWS.map((w) => ({ key: w.key, label: w.label }))}
          value={windowKey}
          onChange={setWindowKey}
        />
      }
      bodyClassName="p-4"
    >
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {tiles.map(([label, value]) => (
          <div key={label} className="rounded-lg border border-border bg-surface-sunken px-3 py-2.5">
            <div className="text-xs text-muted-foreground">{label}</div>
            <div className="mt-1 text-lg font-semibold tabular-nums">{value}</div>
          </div>
        ))}
      </div>

      <div className="mt-4">
        <div className="mb-2 text-xs font-medium text-muted-foreground">Top-6 模型用量分布</div>
        {topModels.list.length === 0 ? (
          <EmptyState>当前时间窗内暂无请求记录</EmptyState>
        ) : (
          <div className="flex flex-col gap-1.5">
            {topModels.list.map((m) => (
              <div
                key={m.model}
                className="grid grid-cols-1 gap-1 rounded-lg px-2 py-1.5 transition-colors hover:bg-accent/50 sm:grid-cols-[180px_minmax(0,1fr)_auto] sm:items-center sm:gap-3"
              >
                <div className="truncate text-xs font-medium" title={m.model}>
                  {m.model}
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                  <div
                    className="h-full rounded-full bg-primary/80 transition-all duration-500"
                    style={{ width: `${(m.total / topModels.max) * 100}%` }}
                  />
                </div>
                <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-muted-foreground tabular-nums sm:justify-end">
                  <span>{formatCompact(m.requests)} 次</span>
                  <span>{formatCompact(m.total)} tok</span>
                  <span>{m.avg_tokens_per_second > 0 ? `${m.avg_tokens_per_second.toFixed(1)} tok/s` : "—"}</span>
                  <span className={cn(m.error_rate_percent > 0 && "text-destructive-fg")}>
                    错误 {m.error_rate_percent.toFixed(1)}%
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </SectionCard>
  );
}