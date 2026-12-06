<script lang="ts">
  import { get } from "svelte/store";
  import { link } from "svelte-spa-router";
  import {
    ArrowUpRight,
    Cpu,
    Database,
    Gauge,
    Gpu,
    LoaderCircle,
    MemoryStick,
    Pause,
    Play,
    PowerOff,
  } from "@lucide/svelte";
  import {
    fetchEnvironment,
    fetchPerformance,
    getAlerts,
    getOpsEventsHistory,
    getPerfSeries,
    opsEventRevision,
  } from "../stores/api";
  import { connectionState } from "../stores/theme";
  import { pageVisible } from "../stores/visibility";
  import { persistentStore } from "../stores/persistent";
  import { createResource } from "../lib/resource";
  import { onRevision } from "../lib/sseRefresh";
  import type { AlertsResponse, EnvironmentResponse, Model, OpsEvent, PerfDevice, PerfSeriesResponse } from "../lib/types";
  import {
    type Points,
    type PerfStore,
    emptyStore,
    mergeResponse,
    seriesKey,
    windowed,
    typicalStep,
    valueAt,
    current,
    gapOf,
    maxOf,
    rate,
    combine,
    sum,
    mean,
    maximum,
    formatBytes,
    formatUsedTotal,
    formatRate,
    niceMax,
    shortGpuName,
  } from "../lib/perfData";
  import TimeChart, { type ChartSeries } from "../components/perf/TimeChart.svelte";
  import CpuHeatmap from "../components/perf/CpuHeatmap.svelte";
  import { hoverTime } from "../components/perf/hover";
  import RelativeTime from "../components/shell/RelativeTime.svelte";
  import {
    CodeBlock,
    EmptyState,
    ErrorState,
    ModelStateBadge,
    Panel,
    PageContainer,
    PageHeader,
    SkeletonRows,
    SkeletonStat,
    SegmentedControl,
    StatCard,
    StatusBadge,
    Toolbar,
  } from "../components/kit/index.js";
  import { Button } from "$lib/components/ui/button/index.js";
  import * as Select from "$lib/components/ui/select/index.js";
  import { environmentKindLabel, opsEventTypeLabel, osFamilyLabel } from "../lib/localize";

  const WINDOWS = [
    { label: "5 分钟", ms: 5 * 60_000 },
    { label: "15 分钟", ms: 15 * 60_000 },
    { label: "1 小时", ms: 60 * 60_000 },
  ] as const;
  const POLL_MS = 5000;
  const ENV_POLL_MS = 15000;
  const SERIES_STALE_MS = 5 * 60_000;
  const FALLBACK_POLL_MS = 60000;
  const KEEP_MS = 61 * 60_000;

  const DISABLED_CONFIG = `performance:
  # 当前配置：关闭全部性能监控
  disabled: true
  # 恢复监控：删除上一行，或改为 disabled: false 后重启`;

  // 时段偏好沿用 perf-window（存序号）；SegmentedControl 用字符串值。
  const windowIndex = persistentStore<number>("perf-window", 0);
  let windowSelection = $state(String(get(windowIndex)));
  $effect(() => {
    const idx = Number(windowSelection);
    windowIndex.set(Number.isInteger(idx) && idx >= 0 && idx < WINDOWS.length ? idx : 0);
  });
  const windowMs = $derived(
    WINDOWS[Math.min(Math.max(0, Number(windowSelection) || 0), WINDOWS.length - 1)].ms,
  );

  // --- real-time polling -------------------------------------------------

  let liveMode = $state<"live" | "paused">("live");
  const paused = $derived(liveMode === "paused");

  let store = $state<PerfStore>(emptyStore());
  let loaded = $state(false);
  let perfDisabled = $state(false);
  let pollError = $state<string | null>(null);
  let pollPending = $state(false);
  let waitingForModel = $state<string[]>([]);
  let lastUpdate = $state<number | null>(null);
  let retryTick = $state(0);
  // server clock minus browser clock, so the window ends at the server's now
  let clockOffset = 0;
  // plain mirror of store.latest for ?after=; read inside async callbacks so
  // the poll effect must not track it (each merge would restart the timer)
  let afterTs = 0;
  let to = $state(Date.now());
  const from = $derived(to - windowMs);

  $effect(() => {
    const isPaused = paused;
    const visible = $pageVisible;
    void retryTick; // manual retry from the error state
    if (isPaused || !visible) return;
    let stopped = false;
    let busy = false;
    const run = () => {
      if (busy) return;
      busy = true;
      pollPending = true;
      void (async () => {
        try {
          const resp = await fetchPerformance(afterTs || undefined);
          if (stopped) return;
          if (!resp) {
            pollError = "无法从服务器获取性能数据";
            return;
          }
          pollError = null;
          if (!resp.enabled) {
            perfDisabled = true;
            store = emptyStore();
            loaded = true;
            return;
          }
          perfDisabled = false;
          waitingForModel = resp.waitingForModel ?? [];
          clockOffset = resp.now - Date.now();
          // a request started before Pause must not move the paused window
          if (!paused) {
            to = resp.now;
            lastUpdate = Date.now();
            store = mergeResponse(store, resp, resp.now - KEEP_MS);
            afterTs = store.latest;
          }
          loaded = true;
        } finally {
          busy = false;
          if (!stopped) pollPending = false;
        }
      })();
    };
    run();
    const timer = setInterval(run, POLL_MS);
    return () => {
      stopped = true;
      clearInterval(timer);
      pollPending = false;
    };
  });

  // Resuming live: jump the window end to now so stale seconds aren't shown.
  let resumeWatch = "";
  $effect(() => {
    const mode = liveMode;
    if (mode === "live" && resumeWatch === "paused") {
      to = Date.now() + clockOffset;
    }
    resumeWatch = mode;
  });

  $effect(() => {
    // the crosshair is shared module state; never leak it across pages
    return () => hoverTime.set(null);
  });

  // --- other endpoints (ui-redesign 8.3) ---------------------------------

  // /api/environment: every 15 s, paused while hidden.
  const envRes = createResource<EnvironmentResponse>("perf:environment", () =>
    fetchEnvironment().then((env) => {
      if (!env) throw new Error("环境信息暂不可用");
      return env;
    }),
  { pollMs: ENV_POLL_MS });

  // alerts + events history: on mount, on opsEventRevision (throttled 5 s)
  // and a 60 s fallback poll; all paused while hidden.
  const alertsRes = createResource<AlertsResponse>("perf:alerts", () => getAlerts(), {
    pollMs: FALLBACK_POLL_MS,
  });
  const eventsRes = createResource<OpsEvent[]>("perf:events", () => getOpsEventsHistory(30), {
    pollMs: FALLBACK_POLL_MS,
  });

  $effect(() => {
    const stop = onRevision(
      opsEventRevision,
      () => {
        void alertsRes.refresh(true);
        void eventsRes.refresh(true);
      },
      { throttleMs: 5000 },
    );
    return stop;
  });

  // --- long-term series ---------------------------------------------------

  let historyMetric = $state("gpu.util");
  let historyHours = $state(24);
  let historyOS = $state("");

  // Keyed by the controls: switching metric/duration/system re-fetches at
  // once, otherwise the cached series lives 5 minutes (mount + at most one
  // refresh per 5 minutes). Unsubscribed while the panel is collapsed? No —
  // the data stays shared in the module cache keyed by parameters.
  const seriesRes = $derived(
    createResource<PerfSeriesResponse>(
      `perf:series:${historyMetric}:${historyHours}:${historyOS}`,
      () => getPerfSeries({ metric: historyMetric, hours: historyHours, os: historyOS || undefined }),
      { staleMs: SERIES_STALE_MS, pollMs: SERIES_STALE_MS },
    ),
  );

  const historyParsed = $derived.by(() => {
    const pts = $seriesRes.data?.series ?? [];
    if (pts.length === 0) {
      const now = Date.now();
      return {
        from: now - historyHours * 3600_000,
        to: now,
        yMax: 100,
        series: [] as Array<{ os: string; color: string; chartSeries: ChartSeries }>,
      };
    }
    const byKey = new Map<string, { os: string; tsMap: Map<number, number> }>();
    let minT = Infinity;
    let maxT = -Infinity;
    let maxV = 0;
    for (const p of pts) {
      const t = Date.parse(p.timestamp);
      if (!Number.isFinite(t)) continue;
      if (t < minT) minT = t;
      if (t > maxT) maxT = t;
      const v = p.value;
      if (v > maxV) maxV = v;
      let group = byKey.get(p.os);
      if (!group) {
        group = { os: p.os, tsMap: new Map() };
        byKey.set(p.os, group);
      }
      group.tsMap.set(t, v);
    }
    // series take chart colours in order; a single series uses --chart-1
    const oses = [...byKey.keys()].sort();
    const chartVar = (i: number): string => `var(--chart-${(i % 8) + 1})`;
    const out: Array<{ os: string; color: string; chartSeries: ChartSeries }> = [];
    for (const [i, osName] of oses.entries()) {
      const g = byKey.get(osName)!;
      const sortedT = [...g.tsMap.keys()].sort((a, b) => a - b);
      const points: Points = {
        t: sortedT,
        v: sortedT.map((k) => g.tsMap.get(k) ?? 0),
      };
      const color = chartVar(i);
      out.push({
        os: osName,
        color,
        chartSeries: { points, color, fill: oses.length === 1 },
      });
    }
    const isPercent = historyMetric.endsWith(".util");
    const yMax = isPercent ? 100 : niceMax(maxV || 100);
    return {
      from: minT === Infinity ? Date.now() - historyHours * 3600_000 : minT,
      to: maxT <= minT ? minT + 60_000 : maxT,
      yMax,
      series: out,
    };
  });

  // --- panel open state (collapsed panels freeze their charts) -----------

  let gpuOpen = $state(true);
  let cpuOpen = $state(true);
  let memOpen = $state(true);
  let loadOpen = $state(true);
  let netOpen = $state(true);
  let procOpen = $state(true);
  let histOpen = $state(true);
  let alertOpen = $state(true);

  // --- series access ------------------------------------------------------

  function pts(device: string, metric: string): Points {
    return windowed(store.series.get(seriesKey(device, metric)), from);
  }

  const devices = $derived([...store.devices.values()]);
  const byKind = (kind: string) =>
    devices.filter((d) => d.kind === kind).sort((a, b) => a.index - b.index || a.id.localeCompare(b.id));
  const gpus = $derived(byKind("gpu"));
  const cpus = $derived(byKind("cpu"));
  // virtual interfaces carry traffic that is also counted on a physical one
  // (Windows names them "Tailscale" and, for Hyper-V and WSL, "vEthernet (...)")
  const VIRTUAL_NET = /^(lo$|docker|veth|br-|virbr|cni|flannel|cali|vxlan|tailscale|wg|tun|tap|zt)/i;
  const nets = $derived.by(() => {
    const all = byKind("net");
    const physical = all.filter((d) => !VIRTUAL_NET.test(d.name));
    return physical.length ? physical : all.filter((d) => d.name !== "lo");
  });

  // break lines where readings are missing for more than 2.5 intervals
  // of the fastest series; slower series use their own interval (gapOf)
  const step = $derived.by(() => {
    let min = 0;
    for (const s of store.series.values()) {
      const st = typicalStep(s);
      if (st > 0 && (min === 0 || st < min)) min = st;
    }
    return min || POLL_MS;
  });
  const maxGap = $derived(step * 2.5);

  /** The latest value, or undefined once it is too old, e.g. a stopped monitor. */
  const latest = (p: Points) => current(p, to, gapOf(p, maxGap));

  /** The value at the hovered time, or the latest. */
  function readout(p: Points): number | undefined {
    return $hoverTime !== null ? valueAt(p, $hoverTime, gapOf(p, maxGap)) : latest(p);
  }

  // A GPU whose monitor waits for a model has no current value, even before
  // its last readings go stale; hovering still shows history. GPUs read by
  // monitors that keep running are not affected.
  const waiting = $derived(new Set(waitingForModel));
  const gpuLatest = (r: GpuRow, p: Points) => (r.off ? undefined : latest(p));
  const gpuReadout = (r: GpuRow, p: Points) => ($hoverTime === null && r.off ? undefined : readout(p));

  const timeFmt = new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  function ago(t: number): string {
    const s = Math.max(0, Math.round((to - t) / 1000));
    if (s < 60) return `${s} 秒前`;
    const m = Math.floor(s / 60);
    return `${m} 分 ${(s % 60).toString().padStart(2, "0")} 秒前`;
  }

  // --- GPUs ---------------------------------------------------------------

  interface GpuRow {
    dev: PerfDevice;
    util: Points;
    memUsed: Points;
    memTotal: number | undefined;
    power: Points;
    powerLimit: Points;
    temp: Points;
    memTemp: Points;
    fan: Points;
    /** its monitor is stopped until a model loads */
    off: boolean;
  }

  const GPU_METRICS = ["gpu.util", "gpu.mem.used", "gpu.power", "gpu.temp", "gpu.mem.temp", "gpu.fan"];
  const gpuWaits = (id: string) =>
    GPU_METRICS.some((m) => waiting.has(store.series.get(seriesKey(id, m))?.source ?? ""));

  const gpuRows = $derived<GpuRow[]>(
    gpus.map((dev) => ({
      dev,
      util: pts(dev.id, "gpu.util"),
      memUsed: pts(dev.id, "gpu.mem.used"),
      memTotal: latest(pts(dev.id, "gpu.mem.total")),
      power: pts(dev.id, "gpu.power"),
      powerLimit: pts(dev.id, "gpu.power.limit"),
      temp: pts(dev.id, "gpu.temp"),
      memTemp: pts(dev.id, "gpu.mem.temp"),
      fan: pts(dev.id, "gpu.fan"),
      off: gpuWaits(dev.id),
    })),
  );

  // any GPU paused while idle; before the first GPU reading only the
  // monitor names tell, and sysmon reads no GPUs
  const gpuOff = $derived(
    gpuRows.length ? gpuRows.some((r) => r.off) : waitingForModel.some((m) => m !== "sysmon"),
  );

  const has = (f: (r: GpuRow) => Points) => gpuRows.some((r) => f(r).t.length > 0);
  const cols = $derived({
    util: has((r) => r.util),
    mem: has((r) => r.memUsed),
    power: has((r) => r.power),
    temp: has((r) => r.temp) || has((r) => r.memTemp),
    memTemp: has((r) => r.memTemp),
    fan: has((r) => r.fan),
  });
  const colCount = $derived(Object.entries(cols).filter(([k, v]) => v && k !== "memTemp").length);

  // shared scales, so rows compare at a glance
  const powerMax = $derived(niceMax(Math.max(50, ...gpuRows.map((r) => maxOf(r.power) ?? 0))));
  const tempMax = $derived(Math.max(90, ...gpuRows.map((r) => Math.max(maxOf(r.memTemp) ?? 0, maxOf(r.temp) ?? 0) + 5)));
  const TEMP_MIN = 20;

  const gpuSummary = $derived.by(() => {
    let used = 0;
    let total = 0;
    let power = 0;
    let havePower = false;
    for (const r of gpuRows) {
      used += gpuLatest(r, r.memUsed) ?? 0;
      total += r.memTotal ?? 0;
      const p = gpuLatest(r, r.power);
      if (p !== undefined) {
        power += p;
        havePower = true;
      }
    }
    const names = new Set(gpuRows.map((r) => shortGpuName(r.dev.name)));
    return {
      label: names.size === 1 ? `${gpuRows.length} × ${[...names][0]}` : `${gpuRows.length} 张 GPU`,
      mem: total > 0 && !gpuRows.some((r) => r.off) ? formatUsedTotal(used, total) : null,
      power: havePower ? `${power.toFixed(0)} W` : null,
    };
  });

  const fmtPct = (v: number | undefined) => (v === undefined ? "–" : `${v.toFixed(0)}`);
  const fmtNum = (v: number | undefined, d = 0) => (v === undefined ? "–" : v.toFixed(d));

  // --- stat cards ----------------------------------------------------------

  const GiB = 1024 ** 3;

  const gpuUtilStat = $derived.by(() => {
    const vals: number[] = [];
    for (const r of gpuRows) {
      if (r.off) continue;
      const v = latest(r.util);
      if (v !== undefined) vals.push(v);
    }
    if (!vals.length) return undefined;
    return vals.reduce((a, b) => a + b, 0) / vals.length;
  });

  const gpuMemStat = $derived.by(() => {
    let used = 0;
    let total = 0;
    let any = false;
    for (const r of gpuRows) {
      const u = gpuLatest(r, r.memUsed);
      if (u !== undefined) {
        used += u;
        any = true;
      }
      total += r.memTotal ?? 0;
    }
    if (!any) return undefined;
    return { used, total };
  });

  const cpuStat = $derived(cpus.length ? latest(combine(cpus.map((d) => pts(d.id, "cpu.util")), mean)) : undefined);

  const memStat = $derived.by(() => {
    const used = latest(pts("system", "mem.used"));
    if (used === undefined) return undefined;
    const total = latest(pts("system", "mem.total"));
    return { used, total };
  });

  const statBytes = (b: number): { value: string; unit: string } =>
    b >= GiB ? { value: (b / GiB).toFixed(1), unit: "GiB" } : { value: String(Math.round(b / 1024 ** 2)), unit: "MiB" };

  // --- system ---------------------------------------------------------------

  const corePts = $derived(cpus.map((d) => pts(d.id, "cpu.util")));
  const cpuAvg = $derived(combine(corePts, mean));
  const cpuMax = $derived(combine(corePts, maximum));
  let hoverCore = $state<number | null>(null);

  const memUsed = $derived(pts("system", "mem.used"));
  const memTotal = $derived(latest(pts("system", "mem.total")));
  const memFree = $derived(pts("system", "mem.free"));
  const memAvail = $derived(pts("system", "mem.available"));
  // used + reclaimable cache + free = total, so the bands stack to the total:
  // apps are used, cache is available - free, the rest is free
  const memCacheTop = $derived<Points>(
    memTotal && memAvail.t.length
      ? { t: memFree.t, v: memFree.v.map((f) => memTotal - f) }
      : { t: [], v: [] },
  );
  const memBreakdown = $derived.by(() => {
    const used = readout(memUsed);
    const free = readout(memFree);
    const avail = readout(memAvail);
    return {
      used,
      cache: avail !== undefined && free !== undefined ? Math.max(0, avail - free) : undefined,
      // Windows reports no free memory apart from the cache, only available
      free: memFree.t.length ? free : avail,
    };
  });
  const swapUsed = $derived(pts("system", "swap.used"));
  const swapTotal = $derived(latest(pts("system", "swap.total")));
  const load1 = $derived(pts("system", "load.1m"));
  const load5 = $derived(pts("system", "load.5m"));
  const load15 = $derived(pts("system", "load.15m"));
  const loadMax = $derived(niceMax(Math.max(cpus.length || 1, maxOf(load1) ?? 0, maxOf(load15) ?? 0)));

  // rates need the point before the window too, windowed() keeps one
  const netRecv = $derived(combine(nets.map((d) => rate(pts(d.id, "net.recv"))), sum));
  const netSent = $derived(combine(nets.map((d) => rate(pts(d.id, "net.sent"))), sum));
  // received is drawn below zero
  const netRecvDown = $derived<Points>({ t: netRecv.t, v: netRecv.v.map((v) => -v) });
  const netMax = $derived(niceMax(Math.max(1000, maxOf(netRecv) ?? 0, maxOf(netSent) ?? 0)));

  const C1 = "var(--chart-1)";
  const C2 = "var(--chart-2)";
  const one = (points: Points, fill = true): ChartSeries[] => [{ points, color: C1, fill }];

  // 5-step heat ramp for the legend: state is never colour alone (9.1)
  const HEAT_LEGEND = [
    { color: "var(--heat-0)", label: "0%" },
    { color: "var(--heat-1)", label: "25%" },
    { color: "var(--heat-2)", label: "50%" },
    { color: "var(--heat-3)", label: "75%" },
    { color: "var(--heat-4)", label: "100%" },
  ];

  const HISTORY_METRIC_LABELS: Record<string, string> = {
    "gpu.util": "GPU 利用率 (%)",
    "gpu.temp": "GPU 温度 (°C)",
    "gpu.mem.used": "GPU 显存 (字节)",
    "cpu.util": "CPU 利用率 (%)",
    "mem.used": "物理内存已用 (字节)",
    "mem.commit.used": "Windows 提交内存",
    "system.temp": "系统温度 (°C)",
  };
  const HISTORY_HOURS_LABELS: Record<string, string> = {
    "1": "1 小时 (原始)",
    "6": "6 小时 (1分钟)",
    "24": "24 小时 (1分钟)",
    "168": "7 天 (1小时)",
  };
  const HISTORY_OS_LABELS: Record<string, string> = {
    "": "全部系统",
    windows: "Windows",
    linux: "Linux",
    darwin: "macOS",
  };

  const envInfo = $derived($envRes.data);
  const alertsInfo = $derived($alertsRes.data);
  const opsEvents = $derived($eventsRes.data ?? []);

  // Environment payload states only carry what the badge needs.
  const asModel = (id: string, state: string): Model => ({ id, state } as Model);

  const chartActive = (open: boolean) => open && $pageVisible;

  const HISTORY_MAX_GAP = $derived(historyHours > 48 ? 7200_000 : historyHours > 2 ? 180_000 : 60_000);
</script>

<PageContainer layout="dashboard">
  <PageHeader title="性能监控" icon={Gauge} description="GPU、CPU、内存、网络与进程的实时指标；悬停图表可同步查看任意时刻读数。">
    {#snippet meta()}
      <a
        href="https://github.com/mostlygeek/llama-swap/discussions/771"
        target="_blank"
        rel="noopener noreferrer"
        title="实验性功能：说明与反馈（GitHub Discussion）"
        class="focus-visible:ring-ring/50 inline-flex items-center rounded-md outline-none focus-visible:ring-2"
      >
        <StatusBadge tone="warning" size="sm">
          实验
          <ArrowUpRight class="size-3" aria-hidden="true" />
        </StatusBadge>
      </a>
      {#if pollPending}
        <LoaderCircle class="text-muted-foreground size-3 animate-spin" aria-hidden="true" />
      {/if}
      {#if lastUpdate !== null}
        <span>更新于&nbsp;<RelativeTime ts={lastUpdate} /></span>
      {/if}
      {#if $hoverTime !== null}
        <span class="bg-muted text-muted-foreground rounded-full px-2 py-0.5 text-xs tabular-nums">
          {timeFmt.format($hoverTime)} · {ago($hoverTime)}
        </span>
      {/if}
      {#if $connectionState !== "connected"}
        <StatusBadge tone="neutral" size="sm">数据可能已过期</StatusBadge>
      {/if}
    {/snippet}
    {#snippet actions()}
      <SegmentedControl
        options={WINDOWS.map((w, i) => ({ value: String(i), label: w.label }))}
        bind:value={windowSelection}
        size="sm"
        ariaLabel="时间窗口"
      />
      <Button
        variant="outline"
        size="sm"
        onclick={() => (liveMode = paused ? "live" : "paused")}
        title={paused ? "恢复实时刷新" : "暂停实时刷新"}
      >
        {#if paused}
          <Play class="size-4" aria-hidden="true" /> 实时
        {:else}
          <Pause class="size-4" aria-hidden="true" /> 暂停
        {/if}
      </Button>
    {/snippet}
  </PageHeader>

  {#if !loaded && !pollError}
    <div class="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {#each Array.from({ length: 4 }) as _, i (i)}
        <SkeletonStat />
      {/each}
    </div>
    <Panel title="加载中">
      <SkeletonRows rows={3} />
    </Panel>
  {:else if pollError && !loaded}
    <ErrorState message={pollError} onretry={() => retryTick++} />
  {:else if perfDisabled}
    <Panel>
      <div class="flex flex-col items-center gap-6 py-4">
        <EmptyState
          icon={PowerOff}
          title="性能监控已关闭"
          description="配置文件中设置了 performance.disabled: true，llama-swap 不再采集 GPU、CPU、内存与网络指标。移除该配置并重启后即可恢复。"
        >
          {#snippet action()}
            <Button href="#/help">查看文档</Button>
          {/snippet}
        </EmptyState>
        <CodeBlock code={DISABLED_CONFIG} language="yaml" title="config.yaml" class="w-full max-w-md" />
      </div>
    </Panel>
  {:else if devices.length === 0}
    <EmptyState
      icon={Gauge}
      title="暂无监控数据"
      description="监控器尚未上报任何读数；若持续为空，请检查 performance 配置以及 llama-swap 日志中的监控器报错。"
    />
  {:else}
    <!-- 统计行 -->
    <div class="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <StatCard
        label="GPU 平均利用率"
        value={gpuUtilStat === undefined ? "–" : gpuUtilStat.toFixed(0)}
        unit={gpuUtilStat === undefined ? undefined : "%"}
        icon={Gpu}
        hint={gpuRows.length === 0 ? "未检测到 GPU" : gpuOff ? "未加载模型，GPU 监控已暂停" : gpuSummary.label}
      />
      <StatCard
        label="显存占用"
        value={gpuMemStat === undefined ? "–" : statBytes(gpuMemStat.used).value}
        unit={gpuMemStat === undefined ? undefined : statBytes(gpuMemStat.used).unit}
        icon={Database}
        hint={
          gpuMemStat === undefined
            ? "暂无显存读数"
            : gpuMemStat.total > 0
              ? `共 ${formatBytes(gpuMemStat.total)} · ${Math.round((gpuMemStat.used / gpuMemStat.total) * 100)}%`
              : formatBytes(gpuMemStat.used)
        }
      />
      <StatCard
        label="CPU"
        value={cpuStat === undefined ? "–" : cpuStat.toFixed(0)}
        unit={cpuStat === undefined ? undefined : "%"}
        icon={Cpu}
        hint={cpus.length === 0 ? "暂无 CPU 读数" : `${cpus.length} 逻辑核心 · 最繁忙核心 ${fmtPct(readout(cpuMax))}%`}
      />
      <StatCard
        label="内存"
        value={memStat === undefined ? "–" : statBytes(memStat.used).value}
        unit={memStat === undefined ? undefined : statBytes(memStat.used).unit}
        icon={MemoryStick}
        hint={
          memStat === undefined
            ? "暂无内存读数"
            : memStat.total
              ? `共 ${formatBytes(memStat.total)} · ${Math.round((memStat.used / memStat.total) * 100)}%`
              : formatBytes(memStat.used)
        }
      />
    </div>

    <!-- GPU -->
    <Panel
      title="GPU"
      description={gpuRows.length ? `${gpuSummary.label}${gpuSummary.mem ? ` · 显存 ${gpuSummary.mem}` : ""}${gpuSummary.power ? ` · 功耗 ${gpuSummary.power}` : ""}` : undefined}
      collapsible
      bind:open={gpuOpen}
      storageKey="perf-panel-gpu"
    >
      {#snippet actions()}
        {#if gpuOff}
          <span class="text-muted-foreground flex items-center gap-1 text-xs" role="status">
            <PowerOff class="size-3.5" aria-hidden="true" />
            未加载模型，GPU 监控已暂停
          </span>
        {/if}
      {/snippet}

      {#if gpuRows.length === 0}
        {#if !gpuOff}
          <EmptyState
            title="暂无 GPU 读数"
            description="请检查 llama-swap 日志中是否有监控器报错。"
            class="py-6"
          />
        {/if}
      {:else}
        <div class="gpu-grid" style:--cols={colCount}>
          <!-- column headers, wide screens only -->
          <div class="gpu-head">
            <div></div>
            {#if cols.util}<div>利用率 <span class="unit">%</span></div>{/if}
            {#if cols.mem}<div>显存</div>{/if}
            {#if cols.power}<div>功耗 <span class="unit">W</span></div>{/if}
            {#if cols.temp}
              <div class="flex items-center gap-2">
                温度 <span class="unit">°C{#if cols.memTemp}&nbsp;核心 / 显存{/if}</span>
              </div>
            {/if}
            {#if cols.fan}<div>风扇 <span class="unit">%</span></div>{/if}
          </div>

          {#each gpuRows as r (r.dev.id)}
            <!-- dimmed while off: the charts are old readings -->
            <div class={["gpu-row transition-opacity", r.off && "opacity-50"]}>
              <div class="min-w-0">
                <div class="flex items-baseline gap-2">
                  <span class="text-sm font-semibold whitespace-nowrap tabular-nums">{r.dev.index}</span>
                  <span class="text-muted-foreground break-words text-sm" title={r.dev.name}>
                    {shortGpuName(r.dev.name)}
                  </span>
                </div>
                <div class="text-muted-foreground truncate font-mono text-xs" title={r.dev.id}>
                  {r.dev.id}
                </div>
              </div>

              {#if cols.util}
                <div class="cell">
                  <div class="readout">
                    <span class="cell-label">利用率</span>
                    <span class="value">{fmtPct(gpuReadout(r, r.util))}<span class="unit">%</span></span>
                  </div>
                  <TimeChart
                    series={one(r.util)}
                    {from}
                    {to}
                    yMax={100}
                    {maxGap}
                    label="GPU 利用率"
                    active={chartActive(gpuOpen)}
                  />
                </div>
              {/if}
              {#if cols.mem}
                {@const used = gpuReadout(r, r.memUsed)}
                <div class="cell">
                  <div class="readout">
                    <span class="cell-label">显存</span>
                    <span class="value">
                      {#if used === undefined}–{:else if r.memTotal}{formatUsedTotal(used, r.memTotal).replace(
                          / [GM]iB$/,
                          "",
                        )}<span class="unit">{r.memTotal >= GiB ? "GiB" : "MiB"}</span
                        >{:else}{formatBytes(used)}{/if}</span
                      >
                  </div>
                  <TimeChart
                    series={one(r.memUsed)}
                    {from}
                    {to}
                    yMax={r.memTotal ?? niceMax(maxOf(r.memUsed) ?? 1)}
                    {maxGap}
                    label="GPU 显存占用"
                    active={chartActive(gpuOpen)}
                  />
                </div>
              {/if}
              {#if cols.power}
                {@const power = gpuReadout(r, r.power)}
                {@const limit = gpuReadout(r, r.powerLimit)}
                <div class="cell">
                  <div class="readout">
                    <span class="cell-label">功耗</span>
                    <span class="value"
                      >{fmtNum(power)}{power !== undefined && limit !== undefined ? ` / ${fmtNum(limit)}` : ""}<span
                        class="unit">W</span
                      ></span
                    >
                  </div>
                  <TimeChart
                    series={one(r.power)}
                    {from}
                    {to}
                    yMax={powerMax}
                    {maxGap}
                    label="GPU 功耗"
                    active={chartActive(gpuOpen)}
                  />
                </div>
              {/if}
              {#if cols.temp}
                <div class="cell">
                  <div class="readout">
                    <span class="cell-label">温度</span>
                    <span class="value">
                      {fmtNum(gpuReadout(r, r.temp))}{#if cols.memTemp}<span class="value-2"
                          >/{fmtNum(gpuReadout(r, r.memTemp))}</span
                        >{/if}<span class="unit">°C</span></span
                      >
                  </div>
                  <TimeChart
                    series={one(r.temp.t.length ? r.temp : r.memTemp, false)}
                    {from}
                    {to}
                    yMin={TEMP_MIN}
                    yMax={tempMax}
                    {maxGap}
                    label="GPU 温度"
                    active={chartActive(gpuOpen)}
                  />
                </div>
              {/if}
              {#if cols.fan}
                <div class="cell">
                  <div class="readout">
                    <span class="cell-label">风扇</span>
                    <span class="value">{fmtPct(gpuReadout(r, r.fan))}<span class="unit">%</span></span>
                  </div>
                  <TimeChart
                    series={one(r.fan, false)}
                    {from}
                    {to}
                    yMax={100}
                    {maxGap}
                    label="GPU 风扇转速"
                    active={chartActive(gpuOpen)}
                  />
                </div>
              {/if}
            </div>
          {/each}
        </div>
      {/if}
    </Panel>

    <!-- CPU 热力图 -->
    {#if cpus.length}
      <Panel
        title="CPU"
        description={`${cpus.length} 逻辑核心 · 平均 ${fmtPct(readout(cpuAvg))}% · 最繁忙核心 ${fmtPct(readout(cpuMax))}%`}
        collapsible
        bind:open={cpuOpen}
        storageKey="perf-panel-cpu"
      >
        {#if hoverCore !== null}
          <div class="text-muted-foreground mb-2 text-xs tabular-nums">
            核心 {cpus[hoverCore]?.index}: {fmtPct(readout(corePts[hoverCore]))}%
          </div>
        {/if}
        <div class="chart-row">
          <div class="axis">
            <span class="top-0">100%</span>
            <span class="bottom-0">0</span>
          </div>
          <div class="min-w-0 flex-1">
            <TimeChart
              series={[
                { points: cpuMax, color: C1, thin: true },
                { points: cpuAvg, color: C2, fill: true },
              ]}
              {from}
              {to}
              yMax={100}
              height={40}
              {maxGap}
              label="CPU 平均及最繁忙核心利用率"
              active={chartActive(cpuOpen)}
            />
          </div>
        </div>
        <div class="chart-row mt-2">
          <div class="axis">
            <span class="top-0">核心 0</span>
            <span class="bottom-0">{cpus.length - 1}</span>
          </div>
          <div class="min-w-0 flex-1">
            <CpuHeatmap cores={corePts} {from} {to} {maxGap} bind:hoverCore active={chartActive(cpuOpen)} />
          </div>
        </div>
        <div class="text-muted-foreground mt-2 flex flex-wrap items-center gap-2 text-xs">
          <span>核心利用率</span>
          {#each HEAT_LEGEND as step (step.label)}
            <span class="inline-flex items-center gap-1">
              <i class="inline-block size-2.5 rounded-sm" style:background-color={step.color}></i>
              <span class="tabular-nums">{step.label}</span>
            </span>
          {/each}
          <span class="ml-auto inline-flex items-center gap-1"><i class="legend-line" style:background={C1}></i>最繁忙核心</span>
          <span class="inline-flex items-center gap-1"><i class="legend-line" style:background={C2}></i>平均</span>
        </div>
      </Panel>
    {/if}

    <!-- 内存 | 负载 | 网络：xl 三列，lg 两列，更窄一列 -->
    <div class="grid grid-cols-1 gap-4 lg:grid-cols-2 xl:grid-cols-3">
      <Panel title="内存" collapsible bind:open={memOpen} storageKey="perf-panel-memory">
        <div class="text-muted-foreground mb-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs tabular-nums">
          <span class="legend" title="程序占用的内存，包括 llama-swap 及其运行的模型进程">
            <i class="legend-swatch" style:background={C2}></i>应用占用
            <span class="text-foreground">{memBreakdown.used === undefined ? "–" : formatBytes(memBreakdown.used)}</span>
          </span>
          {#if memCacheTop.t.length}
            <span class="legend" title="系统页面缓存及缓冲区，程序需要时可回收；使用 mmap 加载的模型文件会显示在此处。">
              <i class="legend-swatch" style:background={C1}></i>缓存
              <span class="text-foreground">{memBreakdown.cache === undefined ? "–" : formatBytes(memBreakdown.cache)}</span>
            </span>
          {/if}
          <span class="legend" title="完全未被占用的空闲内存">
            <i class="legend-swatch legend-swatch-empty"></i>空闲
            <span class="text-foreground">{memBreakdown.free === undefined ? "–" : formatBytes(memBreakdown.free)}</span>
          </span>
          {#if swapTotal}
            <span class="legend">
              交换分区
              <span class="text-foreground">
                {#if readout(swapUsed) !== undefined}{formatUsedTotal(readout(swapUsed)!, swapTotal)}{:else}–{/if}
              </span>
            </span>
          {/if}
        </div>
        <div class="chart-row">
          <div class="axis">
            {#if memTotal}<span class="top-0">{formatBytes(memTotal)}</span>{/if}
            <span class="bottom-0">0</span>
          </div>
          <div class="min-w-0 flex-1">
            <TimeChart
              series={[
                { points: memCacheTop, base: memUsed, color: C1, fill: true, fillOpacity: 0.3, thin: true },
                { points: memUsed, color: C2, fill: true, fillOpacity: 0.35 },
              ]}
              {from}
              {to}
              yMax={memTotal ?? niceMax(maxOf(memUsed) ?? 1)}
              height={72}
              {maxGap}
              refs={memTotal ? [{ value: memTotal }] : []}
              label="应用与缓存内存占用"
              active={chartActive(memOpen)}
            />
          </div>
        </div>
      </Panel>

      <!-- Windows has no load average -->
      {#if load1.t.length}
        <Panel title="负载" collapsible bind:open={loadOpen} storageKey="perf-panel-load">
          <div class="text-muted-foreground mb-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
            <span class="legend"><i class="legend-line" style:background={C2}></i>1 分钟 <span class="text-foreground tabular-nums">{fmtNum(readout(load1), 2)}</span></span>
            <span class="legend"><i class="legend-line" style:background={C1}></i>15 分钟 <span class="text-foreground tabular-nums">{fmtNum(readout(load15), 2)}</span></span>
            <span class="tabular-nums">5 分钟 {fmtNum(readout(load5), 2)}</span>
          </div>
          <div class="chart-row">
            <div class="axis">
              <span class="top-0">{loadMax}</span>
              <span class="bottom-0">0</span>
            </div>
            <div class="min-w-0 flex-1">
              <TimeChart
                series={[
                  { points: load15, color: C1, thin: true },
                  { points: load1, color: C2, fill: true },
                ]}
                {from}
                {to}
                yMax={loadMax}
                height={56}
                {maxGap}
                refs={cpus.length ? [{ value: cpus.length, label: `${cpus.length} 核心` }] : []}
                label="系统平均负载"
                active={chartActive(loadOpen)}
              />
            </div>
          </div>
        </Panel>
      {/if}

      <Panel title="网络" collapsible bind:open={netOpen} storageKey="perf-panel-net">
        <div class="text-muted-foreground mb-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs tabular-nums">
          <span class="legend"><i class="legend-line" style:background={C1}></i>发送 <span class="text-foreground">{readout(netSent) === undefined ? "–" : formatRate(readout(netSent)!)}</span></span>
          <span class="legend"><i class="legend-line" style:background={C2}></i>接收 <span class="text-foreground">{readout(netRecv) === undefined ? "–" : formatRate(readout(netRecv)!)}</span></span>
          <span class="min-w-0 truncate" title={nets.map((n) => n.name).join(", ")}>{nets.map((n) => n.name).join(", ")}</span>
        </div>
        <div class="chart-row">
          <div class="axis">
            <span class="top-0">↑ {formatRate(netMax)}</span>
            <span class="top-1/2 -translate-y-1/2">0</span>
            <span class="bottom-0">↓ {formatRate(netMax)}</span>
          </div>
          <div class="min-w-0 flex-1">
            <TimeChart
              series={[
                { points: netSent, color: C1, fill: true, fillTo: 0, fillOpacity: 0.3 },
                { points: netRecvDown, color: C2, fill: true, fillTo: 0, fillOpacity: 0.3 },
              ]}
              {from}
              {to}
              yMin={-netMax}
              yMax={netMax}
              height={80}
              {maxGap}
              refs={[{ value: 0 }]}
              label="网络吞吐量（上方发送，下方接收）"
              active={chartActive(netOpen)}
            />
          </div>
        </div>
      </Panel>
    </div>

    <!-- 进程与模型 -->
    <Panel
      title="进程与模型"
      description={envInfo
        ? `${osFamilyLabel(envInfo.os)} (${envInfo.arch}) · ${environmentKindLabel(envInfo.environment)}${envInfo.environment_name ? ` (${envInfo.environment_name})` : ""}${envInfo.host.temp_celsius !== undefined ? ` · 温度 ${envInfo.host.temp_celsius.toFixed(1)}°C` : ""}${envInfo.host.mem_commit_used_bytes !== undefined && envInfo.host.mem_commit_limit_bytes ? ` · 提交内存 ${formatUsedTotal(envInfo.host.mem_commit_used_bytes, envInfo.host.mem_commit_limit_bytes)} (${(envInfo.host.mem_commit_percent ?? 0).toFixed(0)}%)` : ""}`
        : undefined}
      collapsible
      bind:open={procOpen}
      storageKey="perf-panel-processes"
    >
      {#snippet actions()}
        {#if $envRes.refreshing}
          <LoaderCircle class="text-muted-foreground size-3.5 animate-spin" aria-hidden="true" />
        {/if}
      {/snippet}

      {#if $envRes.loading && !envInfo}
        <SkeletonRows rows={3} />
      {:else if $envRes.error && !envInfo}
        <ErrorState message={$envRes.error.message} onretry={() => void envRes.refresh(true)} />
      {:else if envInfo}
        <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <div class="bg-muted/25 border-border/70 rounded-xl border p-3 text-xs">
            <div class="flex items-center justify-between gap-2">
              <span class="text-foreground font-medium">llama-swap 主服务</span>
              <span class="bg-muted text-muted-foreground rounded-md px-2 py-0.5 font-mono tabular-nums">PID {envInfo.server.pid}</span>
            </div>
            <div class="text-muted-foreground mt-1.5 font-semibold tabular-nums">
              常驻内存 {envInfo.server.process_rss_bytes ? formatBytes(envInfo.server.process_rss_bytes) : formatBytes(envInfo.server.go_alloc_bytes)}
              · CPU {(envInfo.server.process_cpu_percent ?? 0).toFixed(1)}%
              · {envInfo.server.inflight_count} 个进行中请求
            </div>
          </div>
          {#each envInfo.models as mp (mp.model)}
            <div class="bg-muted/25 border-border/70 rounded-xl border p-3 text-xs">
              <div class="flex items-center justify-between gap-2">
                <a
                  href={`/models/${encodeURIComponent(mp.model)}`}
                  use:link
                  class="text-foreground hover:text-link min-w-0 truncate font-medium hover:underline"
                  title="查看模型 {mp.model}"
                >
                  {mp.model}
                </a>
                <span class="shrink-0">
                  <ModelStateBadge model={asModel(mp.model, mp.state)} size="sm" />
                </span>
              </div>
              <div class="text-muted-foreground mt-1.5 tabular-nums">
                PID {mp.pid || "-"} · 内存 {mp.rss_bytes ? formatBytes(mp.rss_bytes) : "-"} · CPU {(mp.cpu_percent ?? 0).toFixed(1)}% · {mp.inflight} 个进行中
              </div>
            </div>
          {/each}
        </div>

        {#if envInfo.disks.length > 0}
          <div class="mt-4 space-y-2 border-t pt-3">
            <div class="text-muted-foreground text-xs font-medium">磁盘存储</div>
            <div class="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {#each envInfo.disks as d (d.mount)}
                <div class="rounded-lg border p-2.5 text-xs">
                  <div class="flex items-center justify-between gap-2">
                    <span class="truncate font-mono font-medium" title={d.mount}>{d.mount}</span>
                    <span class="text-muted-foreground tabular-nums">{d.used_percent.toFixed(1)}%</span>
                  </div>
                  <div class="bg-muted mt-1.5 h-1.5 w-full overflow-hidden rounded-full">
                    <div
                      class="bg-chart-1 h-full rounded-full"
                      style:width={`${Math.min(100, Math.max(0, d.used_percent)).toFixed(1)}%`}
                    ></div>
                  </div>
                  <div class="text-muted-foreground mt-1 tabular-nums">
                    {formatUsedTotal(d.used_bytes, d.total_bytes)}（剩余 {formatBytes(d.free_bytes)}）
                  </div>
                </div>
              {/each}
            </div>
          </div>
        {/if}

        {#if envInfo.gpus && envInfo.gpus.some((g) => g.clock_sm_mhz || g.pstate || g.throttled !== undefined)}
          <div class="mt-4 space-y-2 border-t pt-3">
            <div class="text-muted-foreground text-xs font-medium">GPU 频率、P-State 与计算进程</div>
            <div class="grid gap-2 sm:grid-cols-2">
              {#each envInfo.gpus as gpu (gpu.id)}
                <div class="rounded-lg border p-2.5 text-xs tabular-nums">
                  <div class="flex items-center justify-between gap-2">
                    <span class="font-medium">{gpu.name}</span>
                    <span class={gpu.throttled ? "text-destructive-fg font-semibold" : "text-muted-foreground"}>
                      {gpu.pstate ? `${gpu.pstate} · ` : ""}{gpu.throttled ? `已降频 (${gpu.throttle_reason || "硬件限制"})` : "无降频"}
                    </span>
                  </div>
                  <div class="text-muted-foreground mt-1">
                    核心频率 {gpu.clock_sm_mhz ? `${gpu.clock_sm_mhz.toFixed(0)} MHz` : "-"} · 显存频率 {gpu.clock_mem_mhz ? `${gpu.clock_mem_mhz.toFixed(0)} MHz` : "-"}
                  </div>
                </div>
              {/each}
            </div>
            {#if envInfo.gpu_procs && envInfo.gpu_procs.length > 0}
              <div class="flex flex-wrap gap-2 text-xs">
                {#each envInfo.gpu_procs as gp (`${gp.pid}-${gp.gpu_uuid}`)}
                  <span class="bg-muted/20 rounded-md border px-2 py-1 font-mono tabular-nums">
                    PID {gp.pid} · {gp.name.split(/[\\/]/).pop()} · {gp.used_mib.toFixed(0)} MiB
                  </span>
                {/each}
              </div>
            {/if}
          </div>
        {/if}
      {/if}
    </Panel>

    <!-- 历史趋势 -->
    <Panel
      title="历史趋势"
      description="持久化的长期指标，按操作系统对比（每 15 秒记录一次）"
      collapsible
      bind:open={histOpen}
      storageKey="perf-panel-history"
    >
      {#snippet actions()}
        {#if $seriesRes.refreshing}
          <LoaderCircle class="text-muted-foreground size-3.5 animate-spin" aria-hidden="true" />
        {/if}
      {/snippet}

      <Toolbar>
        {#snippet start()}
          <Select.Root
            type="single"
            value={historyMetric}
            onValueChange={(v) => {
              if (v) historyMetric = v;
            }}
          >
            <Select.Trigger size="sm" class="text-xs" aria-label="历史指标">
              {HISTORY_METRIC_LABELS[historyMetric] ?? historyMetric}
            </Select.Trigger>
            <Select.Content>
              {#each Object.entries(HISTORY_METRIC_LABELS) as [val, lbl] (val)}
                <Select.Item value={val}>{lbl}</Select.Item>
              {/each}
            </Select.Content>
          </Select.Root>

          <Select.Root
            type="single"
            value={String(historyHours)}
            onValueChange={(v) => {
              if (v) historyHours = Number(v);
            }}
          >
            <Select.Trigger size="sm" class="text-xs" aria-label="历史时长">
              {HISTORY_HOURS_LABELS[String(historyHours)] ?? `${historyHours} 小时`}
            </Select.Trigger>
            <Select.Content>
              {#each Object.entries(HISTORY_HOURS_LABELS) as [val, lbl] (val)}
                <Select.Item value={val}>{lbl}</Select.Item>
              {/each}
            </Select.Content>
          </Select.Root>

          <Select.Root
            type="single"
            value={historyOS || "__all__"}
            onValueChange={(v) => {
              historyOS = v === "__all__" ? "" : (v ?? "");
            }}
          >
            <Select.Trigger size="sm" class="text-xs" aria-label="历史系统">
              {HISTORY_OS_LABELS[historyOS] ?? historyOS}
            </Select.Trigger>
            <Select.Content>
              <Select.Item value="__all__">全部系统</Select.Item>
              <Select.Item value="windows">Windows</Select.Item>
              <Select.Item value="linux">Linux</Select.Item>
              <Select.Item value="darwin">macOS</Select.Item>
            </Select.Content>
          </Select.Root>
        {/snippet}
      </Toolbar>

      <div class="mt-3">
        {#if $seriesRes.error && historyParsed.series.length === 0}
          <ErrorState message={$seriesRes.error.message} onretry={() => void seriesRes.refresh(true)} />
        {:else if historyParsed.series.length === 0}
          <p class="text-muted-foreground text-xs">当前筛选暂无持久化采样数据（启用后每 15 秒自动记录一次）。</p>
        {:else}
          <div class="text-muted-foreground flex flex-wrap items-center gap-3 text-xs">
            {#each historyParsed.series as item (item.os)}
              <span class="legend">
                <i class="legend-line" style:background={item.color}></i>{osFamilyLabel(item.os) !== "未知系统" ? osFamilyLabel(item.os) : item.os}
              </span>
            {/each}
            <span class="ml-auto tabular-nums">
              最大值 {historyMetric.includes(".used") ? formatBytes(historyParsed.yMax) : historyParsed.yMax.toFixed(0)}
            </span>
          </div>
          <div class="mt-2">
            <TimeChart
              series={historyParsed.series.map((s) => s.chartSeries)}
              from={historyParsed.from}
              to={historyParsed.to}
              yMax={historyParsed.yMax}
              height={72}
              maxGap={HISTORY_MAX_GAP}
              label="跨系统持久化指标曲线"
              active={chartActive(histOpen)}
            />
          </div>
        {/if}
      </div>
    </Panel>

    <!-- 告警与事件 -->
    <Panel title="告警与事件" collapsible bind:open={alertOpen} storageKey="perf-panel-alerts">
      {#snippet actions()}
        {#if $alertsRes.refreshing || $eventsRes.refreshing}
          <LoaderCircle class="text-muted-foreground size-3.5 animate-spin" aria-hidden="true" />
        {/if}
      {/snippet}

      <div class="text-muted-foreground mb-3 text-xs tabular-nums">
        {#if alertsInfo}
          5 分钟错误率
          <span class={alertsInfo.err_rate_5m > 0 ? "text-warning-fg font-semibold" : "text-foreground"}>
            {alertsInfo.err_rate_5m.toFixed(1)}%
          </span>
          · 触发 {alertsInfo.active_count} / 共 {alertsInfo.rules.length} 条规则
        {:else if $alertsRes.error}
          告警状态不可用
        {/if}
      </div>

      {#if alertsInfo && alertsInfo.rules.length > 0}
        <div class="mb-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {#each alertsInfo.rules as rule (rule.name)}
            <div class={["rounded-lg border p-2 text-xs", rule.active ? "border-destructive/30 bg-destructive/10" : "bg-muted/40 border-transparent"]}>
              <div class="flex items-center justify-between gap-2">
                <span class="font-medium">{rule.name}</span>
                <StatusBadge tone={rule.active ? "destructive" : "neutral"} size="sm">
                  {rule.active ? "告警中" : "正常"}
                </StatusBadge>
              </div>
              <div class="text-muted-foreground mt-1 tabular-nums">
                {rule.metric} {rule.op} {rule.threshold} ({rule.for_seconds}s)
                {#if rule.value !== undefined} · 当前 {rule.value.toFixed(1)}{/if}
              </div>
            </div>
          {/each}
        </div>
      {:else if alertsInfo && alertsInfo.rules.length === 0 && !alertsInfo.enabled}
        <p class="text-muted-foreground mb-3 text-xs">告警功能未启用。</p>
      {/if}

      {#if $eventsRes.error && opsEvents.length === 0}
        <ErrorState message={$eventsRes.error.message} onretry={() => void eventsRes.refresh(true)} />
      {:else if opsEvents.length === 0}
        <EmptyState title="暂无运维事件记录" description="模型加载、卸载与告警事件会显示在这里。" class="py-6" />
      {:else}
        <div class="border-border/70 max-h-56 divide-y overflow-y-auto rounded-xl border text-xs">
          {#each opsEvents as ev (ev.id || `${ev.timestamp}-${ev.event_type}-${ev.model}`)}
            <div class="flex flex-wrap items-center gap-2 px-3 py-2">
              <RelativeTime ts={ev.timestamp} class="text-subtle-foreground font-mono tabular-nums" />
              <StatusBadge
                tone={ev.severity === "error" ? "destructive" : ev.severity === "warn" ? "warning" : "neutral"}
                size="sm"
              >
                {opsEventTypeLabel(ev.event_type)}
              </StatusBadge>
              {#if ev.model}
                <a
                  href={`/models/${encodeURIComponent(ev.model)}`}
                  use:link
                  class="text-link font-medium hover:underline"
                  title="查看模型 {ev.model}"
                >
                  {ev.model}
                </a>
              {/if}
              <span
                class={[
                  "min-w-0 flex-1 truncate",
                  ev.severity === "error" ? "text-destructive-fg" : ev.severity === "warn" ? "text-warning-fg" : "text-muted-foreground",
                ]}
              >
                {ev.detail}
              </span>
              <a href="#/logs" class="text-link shrink-0 hover:underline">查看日志</a>
            </div>
          {/each}
        </div>
      {/if}
    </Panel>
  {/if}
</PageContainer>

<style>
  .gpu-grid {
    display: grid;
  }
  .gpu-head {
    display: none;
  }
  .gpu-row {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.75rem 1rem;
    padding: 0.75rem 1rem;
  }
  .gpu-row > :first-child {
    grid-column: 1 / -1;
  }
  .gpu-row + .gpu-row {
    border-top: 1px solid var(--border);
  }
  .cell {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
    min-width: 0;
  }
  .readout {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.5rem;
  }
  .cell-label {
    font-size: 0.75rem;
    color: var(--muted-foreground);
  }
  .value {
    font-size: 0.875rem;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .value-2 {
    font-weight: 400;
    color: var(--muted-foreground);
  }
  .unit {
    margin-left: 0.125rem;
    font-size: 0.75rem;
    font-weight: 400;
    color: var(--muted-foreground);
  }
  .legend {
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
  }
  .legend-line {
    display: inline-block;
    width: 0.6rem;
    height: 2px;
    border-radius: 1px;
  }
  .legend-swatch {
    display: inline-block;
    width: 0.55rem;
    height: 0.55rem;
    border-radius: 2px;
    opacity: 0.6;
  }
  .legend-swatch-empty {
    opacity: 1;
    border: 1px solid var(--border-strong);
  }
  .chart-row {
    display: flex;
    gap: 0.5rem;
  }
  .axis {
    position: relative;
    width: 4rem;
    flex-shrink: 0;
    font-size: 0.75rem;
    line-height: 1;
    color: var(--muted-foreground);
    font-variant-numeric: tabular-nums;
  }
  .axis span {
    position: absolute;
    right: 0;
    white-space: nowrap;
  }

  @media (min-width: 1024px) {
    .gpu-head,
    .gpu-row {
      display: grid;
      grid-template-columns: 13rem repeat(var(--cols), minmax(0, 1fr));
      gap: 0 1.5rem;
      align-items: end;
    }
    .gpu-head {
      padding: 0.5rem 1rem;
      font-size: 0.75rem;
      color: var(--muted-foreground);
      border-bottom: 1px solid var(--border);
    }
    .gpu-row {
      padding: 0.5rem 1rem;
    }
    .gpu-row > :first-child {
      grid-column: auto;
      align-self: center;
    }
    .cell-label {
      display: none;
    }
  }
</style>
