import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, Gauge, MemoryStick, Radio, Zap } from "lucide-react";
import { swapApi } from "@/lib/api";
import { cn, formatUptime } from "@/lib/format";
import { formatGiB } from "@/lib/gpuFilter";
import { usePlatformStore } from "@/stores/platform";
import type { ActivityLogEntry, ActivityStatsData, Model } from "@/lib/types";
import { SmoothLineChart } from "./SpeedChart";
import { LiveRequestsCard } from "./LiveRequestsCard";
import { UsageAnalyticsCard } from "./UsageAnalyticsCard";
import { EmptyState, GhostButton, KpiCard, ProgressBar, SectionCard, StateBadge, Th } from "./opsUi";

export function OverviewTab() {
  const models = usePlatformStore((s) => s.models);
  const gpuSummary = usePlatformStore((s) => s.gpuSummary);
  const sysSummary = usePlatformStore((s) => s.sysSummary);
  const activityRevision = usePlatformStore((s) => s.activityRevision);
  const inflightCount = usePlatformStore((s) => s.inflight.length);
  const loadModel = usePlatformStore((s) => s.loadModel);
  const unloadModel = usePlatformStore((s) => s.unloadModel);

  const [kpiStats, setKpiStats] = useState<ActivityStatsData | null>(null);
  const [recent, setRecent] = useState<ActivityLogEntry[]>([]);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    let dead = false;
    void swapApi.getActivityStats({}).then((d) => !dead && setKpiStats(d)).catch(() => {});
    void swapApi.getActivity({ page: 1, limit: 60 }).then((p) => !dead && setRecent(p.data)).catch(() => {});
    return () => {
      dead = true;
    };
  }, [activityRevision]);

  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(t);
  }, []);

  const quickModels = useMemo(() => {
    const rank = (m: Model) => (m.state === "ready" ? 0 : m.state === "starting" ? 1 : 2);
    return [...models]
      .filter((m) => !m.unlisted)
      .sort((a, b) => rank(a) - rank(b) || (b.cold_loads ?? 0) - (a.cold_loads ?? 0) || (b.uptimeMs ?? 0) - (a.uptimeMs ?? 0))
      .slice(0, 8);
  }, [models]);

  const trendPoints = useMemo(
    () =>
      recent
        .filter((e) => (e.tokens?.tokens_per_second ?? 0) > 0)
        .slice(0, 30)
        .reverse()
        .map((e) => ({
          label: new Date(e.timestamp).toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" }),
          value: e.tokens.tokens_per_second,
        })),
    [recent],
  );

  const liveTps = kpiStats?.window_tokens_per_second || kpiStats?.avg_tokens_per_second;
  const doneCount = (kpiStats?.success_requests ?? 0) + (kpiStats?.error_requests ?? 0);
  const successRate = doneCount > 0 ? ((kpiStats?.success_requests ?? 0) / doneCount) * 100 : undefined;

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          icon={<Zap className="h-4 w-4 text-info" />}
          title="显存"
        >
          <div className="text-2xl font-semibold tabular-nums">
            {formatGiB(gpuSummary?.used)}
            <span className="ml-1 text-sm font-normal text-subtle-foreground">/ {formatGiB(gpuSummary?.total)} GiB</span>
          </div>
          <div className="mt-2">
            <ProgressBar pct={gpuSummary?.memPercent} />
          </div>
          <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground tabular-nums">
            <span>利用率 {gpuSummary?.util !== undefined ? `${gpuSummary.util.toFixed(0)}%` : "—"}</span>
            <span>温度 {gpuSummary?.temp !== undefined ? `${gpuSummary.temp.toFixed(0)}°C` : "—"}</span>
            <span>功耗 {gpuSummary?.power !== undefined ? `${gpuSummary.power.toFixed(0)}W` : "—"}</span>
          </div>
        </KpiCard>

        <KpiCard icon={<MemoryStick className="h-4 w-4 text-info" />} title="系统内存 & CPU">
          <div className="text-2xl font-semibold tabular-nums">
            {formatGiB(sysSummary.used)}
            <span className="ml-1 text-sm font-normal text-subtle-foreground">/ {formatGiB(sysSummary.total)} GiB</span>
          </div>
          <div className="mt-2">
            <ProgressBar pct={sysSummary.memPercent} />
          </div>
          <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground tabular-nums">
            <span>CPU {sysSummary.cpu !== undefined ? `${sysSummary.cpu.toFixed(0)}%` : "—"}</span>
            <span>Load 1m {sysSummary.load1m !== undefined ? sysSummary.load1m.toFixed(2) : "—"}</span>
          </div>
        </KpiCard>

        <KpiCard icon={<Gauge className="h-4 w-4 text-info" />} title="实时推理速度">
          <div className="text-2xl font-semibold tabular-nums">
            {liveTps !== undefined ? liveTps.toFixed(1) : "—"}
            <span className="ml-1 text-sm font-normal text-subtle-foreground">tok/s</span>
          </div>
          <div className="mt-3 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground tabular-nums">
            <span>
              Prompt {kpiStats?.avg_prompt_per_second !== undefined ? `${kpiStats.avg_prompt_per_second.toFixed(1)} tok/s` : "—"}
            </span>
            <span>P50 TTFT {kpiStats?.p50_ttft_ms !== undefined ? `${kpiStats.p50_ttft_ms.toFixed(0)}ms` : "—"}</span>
          </div>
        </KpiCard>

        <KpiCard icon={<Radio className="h-4 w-4 text-info" />} title="实时活跃请求">
          <div className="text-2xl font-semibold tabular-nums">{inflightCount}</div>
          <div className="mt-3 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground tabular-nums">
            <span>成功率 {successRate !== undefined ? `${successRate.toFixed(1)}%` : "—"}</span>
            <span className={cn((kpiStats?.error_requests ?? 0) > 0 && "text-destructive-fg")}>
              错误 {kpiStats?.error_requests ?? 0}
            </span>
          </div>
        </KpiCard>
      </div>

      <UsageAnalyticsCard />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <SectionCard
          className="lg:col-span-7"
          title="模型快速调度"
          action={
            <Link to="/ops/models" className="inline-flex items-center gap-1 text-xs text-link hover:underline">
              查看全部模型 <ArrowRight className="h-3 w-3" />
            </Link>
          }
        >
          {quickModels.length === 0 ? (
            <div className="p-4">
              <EmptyState>暂无模型配置</EmptyState>
            </div>
          ) : (
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-border text-subtle-foreground">
                  <Th className="px-4">模型名称</Th>
                  <Th>状态</Th>
                  <Th className="text-right">最近速度</Th>
                  <Th className="text-right">运行 / 空闲</Th>
                  <Th className="px-4 text-right">操作</Th>
                </tr>
              </thead>
              <tbody>
                {quickModels.map((m) => (
                  <tr key={m.id} className="border-b border-border/60 transition-colors last:border-0 hover:bg-accent/40">
                    <td className="max-w-[200px] px-4 py-2.5">
                      <div className="truncate font-medium" title={m.name || m.id}>
                        {m.name || m.id}
                      </div>
                      <div className="truncate text-[11px] text-subtle-foreground">{m.id}</div>
                    </td>
                    <td className="px-2 py-2.5">
                      <StateBadge model={m} />
                    </td>
                    <td className="px-2 py-2.5 text-right tabular-nums text-muted-foreground">
                      {m.last_tps ? `${m.last_tps.toFixed(1)} tok/s` : "—"}
                    </td>
                    <td className="px-2 py-2.5 text-right tabular-nums text-muted-foreground">
                      {m.state === "ready" && m.uptimeMs
                        ? formatUptime(m.uptimeMs)
                        : m.readyAt
                          ? `空闲 ${formatUptime(now - m.readyAt)}`
                          : "—"}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      {m.state === "ready" || m.state === "starting" ? (
                        <GhostButton danger onClick={() => void unloadModel(m.id)}>
                          释放
                        </GhostButton>
                      ) : (
                        <GhostButton disabled={m.state === "stopping"} onClick={() => void loadModel(m.id)}>
                          唤醒
                        </GhostButton>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </SectionCard>

        <SectionCard
          className="lg:col-span-5"
          title="推理速度趋势"
          action={<span className="text-[11px] text-subtle-foreground">tok/s · 最近 {trendPoints.length} 条</span>}
          bodyClassName="p-3"
        >
          <SmoothLineChart points={trendPoints} unit="tok/s" height={248} emptyText="暂无推理速度记录" />
        </SectionCard>
      </div>

      <LiveRequestsCard recent={recent} />
    </div>
  );
}