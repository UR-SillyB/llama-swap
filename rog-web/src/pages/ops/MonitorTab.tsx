import { useState } from "react";
import { Activity, Cpu, Fan, MemoryStick, MonitorSmartphone, Thermometer, Zap } from "lucide-react";
import { cn, formatBytes, formatUptime } from "@/lib/format";
import { formatGiB, isNonComputeGpu, shortGpuName } from "@/lib/gpuFilter";
import { usePlatformStore } from "@/stores/platform";
import { EmptyState, ProgressBar, Segmented } from "./opsUi";
import { MonitorAlerts } from "./MonitorAlerts";
import { MonitorDoctor } from "./MonitorDoctor";
import { MonitorTrends } from "./MonitorTrends";

type TabKey = "telemetry" | "trends" | "alerts" | "doctor";

const TABS: Array<{ key: TabKey; label: string }> = [
  { key: "telemetry", label: "实时遥测" },
  { key: "trends", label: "历史趋势" },
  { key: "alerts", label: "告警与事件" },
  { key: "doctor", label: "硬件体检" },
];

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-md bg-surface-sunken px-2 py-1.5">
      <div className="text-[10px] text-subtle-foreground">{label}</div>
      <div className="mt-0.5 text-xs font-medium tabular-nums">{value}</div>
    </div>
  );
}

function pct(v: number | undefined): string {
  return v !== undefined ? `${v.toFixed(0)}%` : "—";
}

function MonitorTelemetry() {
  const environment = usePlatformStore((s) => s.environment);
  if (!environment) {
    return <EmptyState className="py-16">遥测数据尚未就绪，请确认 llama-swap 已启用 performance 监控</EmptyState>;
  }

  const gpus = environment.gpus ?? [];
  const computeGpus = gpus.filter((g) => !isNonComputeGpu(g.name));
  const nonComputeGpus = gpus.filter((g) => isNonComputeGpu(g.name));
  const host = environment.host;

  return (
    <div className="flex flex-col gap-4">
      {computeGpus.length > 0 && (
        <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2 xl:grid-cols-3">
          {computeGpus.map((g) => {
            const memPct = g.mem_total_bytes ? ((g.mem_used_bytes ?? 0) / g.mem_total_bytes) * 100 : undefined;
            return (
              <div key={g.id} className="rounded-xl border border-border bg-card p-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <Zap className="h-4 w-4 shrink-0 text-info" />
                    <span className="truncate text-sm font-medium" title={g.name}>
                      {shortGpuName(g.name)}
                    </span>
                  </div>
                  {g.throttled ? (
                    <span className="rounded-md bg-destructive/10 px-1.5 py-0.5 text-[10px] text-destructive-fg">
                      降频
                    </span>
                  ) : g.pstate ? (
                    <span className="rounded-md bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">P-State {g.pstate}</span>
                  ) : null}
                </div>
                <div className="mt-3 flex items-baseline justify-between text-xs text-muted-foreground tabular-nums">
                  <span>显存</span>
                  <span>
                    {formatGiB(g.mem_used_bytes)} / {formatGiB(g.mem_total_bytes)} GiB
                  </span>
                </div>
                <div className="mt-1">
                  <ProgressBar pct={memPct} />
                </div>
                <div className="mt-3 grid grid-cols-3 gap-1.5">
                  <Stat label="利用率" value={pct(g.util_percent)} />
                  <Stat label="核心温度" value={g.temp_celsius !== undefined ? `${g.temp_celsius.toFixed(0)}°C` : "—"} />
                  <Stat label="风扇" value={pct(g.fan_percent)} />
                  <Stat label="功耗" value={g.power_watts !== undefined ? `${g.power_watts.toFixed(0)}W` : "—"} />
                  <Stat label="SM 时钟" value={g.clock_sm_mhz !== undefined ? `${g.clock_sm_mhz.toFixed(0)}MHz` : "—"} />
                  <Stat label="显存时钟" value={g.clock_mem_mhz !== undefined ? `${g.clock_mem_mhz.toFixed(0)}MHz` : "—"} />
                </div>
              </div>
            );
          })}
        </div>
      )}

      {nonComputeGpus.length > 0 && (
        <details className="rounded-xl border border-border bg-card px-4 py-2.5 text-xs text-muted-foreground">
          <summary className="cursor-pointer select-none">
            集成显卡 · {nonComputeGpus.length} 张
          </summary>
          <div className="mt-2 flex flex-col gap-1 text-subtle-foreground">
            {nonComputeGpus.map((g) => (
              <span key={g.id} className="inline-flex items-center gap-1.5">
                <MonitorSmartphone className="h-3 w-3" /> {g.name}
                {g.mem_total_bytes ? ` · ${formatGiB(g.mem_used_bytes)}/${formatGiB(g.mem_total_bytes)} GiB` : ""}
              </span>
            ))}
          </div>
        </details>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="rounded-xl border border-border bg-card p-4">
          <div className="flex items-center gap-2 text-sm font-medium">
            <MemoryStick className="h-4 w-4 text-info" /> 系统资源
          </div>
          <div className="mt-3 flex items-baseline justify-between text-xs text-muted-foreground tabular-nums">
            <span>内存</span>
            <span>
              {formatGiB(host?.mem_used_bytes)} / {formatGiB(host?.mem_total_bytes)} GiB
            </span>
          </div>
          <div className="mt-1">
            <ProgressBar pct={host?.mem_used_percent} />
          </div>
          <div className="mt-3 grid grid-cols-3 gap-1.5">
            <Stat label="CPU 利用率" value={pct(host?.cpu_util_percent)} />
            <Stat label="CPU 核心" value={host?.cpu_cores !== undefined ? `${host.cpu_cores} 核` : "—"} />
            <Stat label="Load 1m" value={host?.load_1m !== undefined ? host.load_1m.toFixed(2) : "—"} />
            <Stat label="Load 5m" value={host?.load_5m !== undefined ? host.load_5m.toFixed(2) : "—"} />
            <Stat label="Swap 已用" value={formatBytes(host?.swap_used_bytes)} />
            <Stat label="机身温度" value={host?.temp_celsius !== undefined ? `${host.temp_celsius.toFixed(0)}°C` : "—"} />
          </div>
        </div>

        <div className="rounded-xl border border-border bg-card p-4">
          <div className="flex items-center gap-2 text-sm font-medium">
            <Activity className="h-4 w-4 text-info" /> 磁盘挂载
          </div>
          <div className="mt-3 flex flex-col gap-2.5">
            {environment.disks.length === 0 ? (
              <span className="text-xs text-subtle-foreground">未检测到磁盘挂载点</span>
            ) : (
              environment.disks.map((d) => (
                <div key={d.mount}>
                  <div className="flex items-baseline justify-between text-xs">
                    <span className="truncate font-medium" title={d.mount}>
                      {d.mount}
                    </span>
                    <span className="ml-2 shrink-0 text-muted-foreground tabular-nums">
                      {formatBytes(d.used_bytes)} / {formatBytes(d.total_bytes)} · {d.used_percent.toFixed(0)}%
                    </span>
                  </div>
                  <div className="mt-1">
                    <ProgressBar pct={d.used_percent} className="h-1" />
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="rounded-xl border border-border bg-card">
          <div className="flex items-center gap-2 border-b border-border px-4 py-3 text-sm font-medium">
            <Cpu className="h-4 w-4 text-info" /> 模型进程
          </div>
          {environment.models.length === 0 ? (
            <div className="px-4 py-6 text-center text-xs text-subtle-foreground">当前没有运行中的模型进程</div>
          ) : (
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-border text-left text-subtle-foreground">
                  <th className="px-4 py-2 font-medium">模型</th>
                  <th className="px-2 py-2 font-medium">状态</th>
                  <th className="px-2 py-2 text-right font-medium">PID</th>
                  <th className="px-2 py-2 text-right font-medium">运行时长</th>
                  <th className="px-2 py-2 text-right font-medium">内存</th>
                  <th className="px-4 py-2 text-right font-medium">请求</th>
                </tr>
              </thead>
              <tbody>
                {environment.models.map((m) => (
                  <tr key={m.model} className="border-b border-border/60 last:border-0">
                    <td className="max-w-[160px] truncate px-4 py-2 font-medium" title={m.model}>
                      {m.model}
                    </td>
                    <td className={cn("px-2 py-2", m.state === "ready" ? "text-success-fg" : "text-muted-foreground")}>{m.state}</td>
                    <td className="px-2 py-2 text-right tabular-nums text-muted-foreground">{m.pid ?? "—"}</td>
                    <td className="px-2 py-2 text-right tabular-nums text-muted-foreground">{formatUptime(m.uptime_ms)}</td>
                    <td className="px-2 py-2 text-right tabular-nums text-muted-foreground">{formatBytes(m.rss_bytes)}</td>
                    <td className="px-4 py-2 text-right tabular-nums text-muted-foreground">{m.inflight}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        <div className="rounded-xl border border-border bg-card">
          <div className="flex items-center gap-2 border-b border-border px-4 py-3 text-sm font-medium">
            <Thermometer className="h-4 w-4 text-info" /> GPU 进程
            <Fan className="ml-auto h-3.5 w-3.5 text-subtle-foreground" />
          </div>
          {(environment.gpu_procs ?? []).length === 0 ? (
            <div className="px-4 py-6 text-center text-xs text-subtle-foreground">未检测到 GPU 进程（或未启用 GPU 进程采集）</div>
          ) : (
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-border text-left text-subtle-foreground">
                  <th className="px-4 py-2 font-medium">PID</th>
                  <th className="px-2 py-2 font-medium">进程</th>
                  <th className="px-2 py-2 text-right font-medium">显存</th>
                  <th className="px-4 py-2 text-right font-medium">GPU</th>
                </tr>
              </thead>
              <tbody>
                {(environment.gpu_procs ?? []).map((p) => (
                  <tr key={`${p.gpu_uuid}-${p.pid}`} className="border-b border-border/60 last:border-0">
                    <td className="px-4 py-2 tabular-nums text-muted-foreground">{p.pid}</td>
                    <td className="max-w-[200px] truncate px-2 py-2 font-medium" title={p.name}>
                      {p.name}
                    </td>
                    <td className="px-2 py-2 text-right tabular-nums text-muted-foreground">{p.used_mib} MiB</td>
                    <td className="max-w-[120px] truncate px-4 py-2 text-right text-subtle-foreground" title={p.gpu_uuid}>
                      {p.gpu_uuid.slice(0, 12)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}

export function MonitorTab() {
  const [tab, setTab] = useState<TabKey>("telemetry");
  const activeAlerts = usePlatformStore((s) => s.alerts?.active_count ?? 0);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <Segmented options={TABS} value={tab} onChange={setTab} />
        {tab === "alerts" && activeAlerts > 0 ? (
          <span className="rounded-md bg-destructive/10 px-2 py-1 text-[11px] text-destructive-fg tabular-nums">
            {activeAlerts} 条告警触发中
          </span>
        ) : null}
      </div>
      {tab === "telemetry" ? <MonitorTelemetry /> : null}
      {tab === "trends" ? <MonitorTrends /> : null}
      {tab === "alerts" ? <MonitorAlerts /> : null}
      {tab === "doctor" ? <MonitorDoctor /> : null}
    </div>
  );
}