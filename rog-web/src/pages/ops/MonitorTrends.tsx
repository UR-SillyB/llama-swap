import { useEffect, useMemo, useState } from "react";
import { LineChart } from "lucide-react";
import { swapApi } from "@/lib/api";
import { cn, formatClock } from "@/lib/format";
import type { PerfSeriesResponse } from "@/lib/types";
import { SmoothLineChart } from "./SpeedChart";
import { EmptyState, SectionCard, Segmented } from "./opsUi";

const GIB = 1024 * 1024 * 1024;

const METRICS = [
  { key: "gpu.util", label: "GPU 利用率", unit: "%", scale: 1, colorVar: "var(--chart-1)" },
  { key: "gpu.mem.used", label: "显存占用", unit: "GiB", scale: 1 / GIB, colorVar: "var(--chart-2)" },
  { key: "gpu.temp", label: "GPU 温度", unit: "°C", scale: 1, colorVar: "var(--chart-5)" },
  { key: "gpu.power", label: "GPU 功耗", unit: "W", scale: 1, colorVar: "var(--chart-4)" },
  { key: "cpu.util", label: "CPU 利用率", unit: "%", scale: 1, colorVar: "var(--chart-3)" },
  { key: "mem.used", label: "内存占用", unit: "GiB", scale: 1 / GIB, colorVar: "var(--chart-6)" },
] as const;

const RANGES = [
  { key: "1", label: "1h", hours: 1 },
  { key: "6", label: "6h", hours: 6 },
  { key: "24", label: "24h", hours: 24 },
  { key: "72", label: "72h", hours: 72 },
] as const;

type MetricKey = (typeof METRICS)[number]["key"];
type RangeKey = (typeof RANGES)[number]["key"];

export function MonitorTrends() {
  const [metric, setMetric] = useState<MetricKey>("gpu.util");
  const [range, setRange] = useState<RangeKey>("24");
  const [data, setData] = useState<PerfSeriesResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    const hours = RANGES.find((r) => r.key === range)!.hours;
    let dead = false;
    setError(null);
    void swapApi
      .getPerfSeries({ metric, hours })
      .then((d) => !dead && setData(d))
      .catch((err: Error) => {
        if (dead) return;
        setData(null);
        setError(err.message);
      });
    return () => {
      dead = true;
    };
  }, [metric, range, reload]);

  const points = useMemo(() => {
    const scale = METRICS.find((m) => m.key === metric)!.scale ?? 1;
    return (data?.series ?? []).map((s) => ({
      label: formatClock(s.timestamp),
      value: s.value * scale,
      sub: `min ${((s.min ?? 0) * scale).toFixed(1)} · max ${((s.max ?? 0) * scale).toFixed(1)}`,
    }));
  }, [data, metric]);

  const active = METRICS.find((m) => m.key === metric)!;

  return (
    <SectionCard
      title={
        <span className="inline-flex items-center gap-2">
          <LineChart className="h-4 w-4 text-info" /> 历史趋势
        </span>
      }
      action={
        <div className="flex flex-wrap items-center gap-2">
          <Segmented options={RANGES.map((r) => ({ key: r.key, label: r.label }))} value={range} onChange={setRange} />
          <button
            type="button"
            onClick={() => setReload((v) => v + 1)}
            className="rounded-md border border-border px-2 py-1 text-[11px] text-muted-foreground transition-colors hover:text-foreground cursor-pointer"
          >
            刷新
          </button>
        </div>
      }
      bodyClassName="p-4"
    >
      <div className="mb-3 flex flex-wrap gap-1.5">
        {METRICS.map((m) => (
          <button
            key={m.key}
            type="button"
            onClick={() => setMetric(m.key)}
            className={cn(
              "rounded-lg border px-2.5 py-1 text-xs transition-colors cursor-pointer",
              metric === m.key
                ? "border-primary bg-primary/10 text-link"
                : "border-border text-muted-foreground hover:text-foreground",
            )}
          >
            {m.label}
          </button>
        ))}
      </div>

      {error ? (
        <EmptyState>加载失败：{error}</EmptyState>
      ) : (
        <>
          <SmoothLineChart
            points={points}
            unit={active.unit}
            colorVar={active.colorVar}
            height={300}
            emptyText={data && !data.persisted ? "该指标暂无持久化历史数据" : "暂无历史数据"}
          />
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-subtle-foreground tabular-nums">
            <span>设备：{data?.device ?? "—"}</span>
            <span>系统：{data?.current_os ?? "—"}</span>
            <span>保留期：{data?.retention_h ?? "—"} 小时</span>
            <span>{data?.persisted ? "已启用持久化" : "未持久化（仅内存窗口）"}</span>
          </div>
        </>
      )}
    </SectionCard>
  );
}