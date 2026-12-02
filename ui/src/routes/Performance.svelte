<script lang="ts">
  import { onMount } from "svelte";
  import { fetchEnvironment, fetchPerformance, getAlerts, getOpsEventsHistory, getPerfSeries, opsEventRevision } from "../stores/api";
  import { persistentStore } from "../stores/persistent";
  import type { AlertsResponse, EnvironmentResponse, OpsEvent, PerfDevice, PerfSeriesResponse } from "../lib/types";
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
  import SegmentedControl from "../components/SegmentedControl.svelte";
  import * as Card from "$lib/components/ui/card/index.js";
  import * as Select from "$lib/components/ui/select/index.js";
  import { Button } from "$lib/components/ui/button/index.js";
  import { environmentKindLabel, modelStateBadgeClass, modelStateLabel, opsEventTypeLabel, osFamilyLabel } from "../lib/localize";
  import { Gauge, Play, PowerOff } from "@lucide/svelte";

  const WINDOWS = [
    { label: "5分钟", ms: 5 * 60_000 },
    { label: "15分钟", ms: 15 * 60_000 },
    { label: "1小时", ms: 60 * 60_000 },
  ] as const;
  const POLL_MS = 5000;
  const KEEP_MS = 61 * 60_000;

  const selectedWindow = persistentStore("perf-window", 0);
  let store = $state<PerfStore>(emptyStore());
  let envInfo = $state<EnvironmentResponse | null>(null);
  let alertsInfo = $state<AlertsResponse | null>(null);
  let opsEvents = $state<OpsEvent[]>([]);
  let historyMetric = $state("gpu.util");
  let historyHours = $state(24);
  let historyOS = $state("");
  let historyResp = $state<PerfSeriesResponse | null>(null);
  let loaded = $state(false);
  let disabled = $state(false);
  // monitors paused until a model loads (unless disableIdlePause)
  let waitingForModel = $state<string[]>([]);
  let paused = $state(false);
  // server clock minus browser clock, so the window ends at the server's now
  let clockOffset = 0;
  let to = $state(Date.now());
  const from = $derived(to - WINDOWS[Math.min($selectedWindow, WINDOWS.length - 1)].ms);

  async function loadLongTermData() {
    const [alerts, events, hist] = await Promise.all([
      getAlerts().catch(() => null),
      getOpsEventsHistory(30).catch(() => []),
      getPerfSeries({ metric: historyMetric, hours: historyHours, os: historyOS || undefined }).catch(() => null),
    ]);
    if (alerts) alertsInfo = alerts;
    opsEvents = events;
    if (hist) historyResp = hist;
  }

  async function poll() {
    const [resp, env] = await Promise.all([
      fetchPerformance(store.latest || undefined),
      fetchEnvironment(),
    ]);
    if (env && !paused) {
      envInfo = env;
    }
    void loadLongTermData();
    // a request started before Pause must not move the paused window
    if (!resp || paused) return;
    // keep polling while off, so the page recovers when it is turned on
    disabled = !resp.enabled;
    if (disabled) {
      store = emptyStore();
      loaded = true;
      return;
    }
    waitingForModel = resp.waitingForModel ?? [];
    clockOffset = resp.now - Date.now();
    to = resp.now;
    store = mergeResponse(store, resp, resp.now - KEEP_MS);
    loaded = true;
  }

  let timer: ReturnType<typeof setInterval> | null = null;
  function schedule() {
    if (timer) clearInterval(timer);
    timer = null;
    if (paused || document.hidden) return;
    timer = setInterval(poll, POLL_MS);
  }

  onMount(() => {
    poll();
    schedule();
    const unsubOps = opsEventRevision.subscribe(() => {
      void loadLongTermData();
    });
    const onVisibility = () => {
      if (!document.hidden && !paused) poll();
      schedule();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      if (timer) clearInterval(timer);
      unsubOps();
      document.removeEventListener("visibilitychange", onVisibility);
      hoverTime.set(null);
    };
  });

  const historyParsed = $derived.by(() => {
    const pts = historyResp?.series ?? [];
    if (pts.length === 0) {
      const now = Date.now();
      return { from: now - historyHours * 3600_000, to: now, yMax: 100, series: [] as Array<{ os: string; color: string; chartSeries: ChartSeries }> };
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
    const osColor = (osName: string): string => {
      if (osName === "windows") return "var(--perf-1)";
      if (osName === "linux") return "var(--perf-2)";
      return "var(--perf-3)";
    };
    const out: Array<{ os: string; color: string; chartSeries: ChartSeries }> = [];
    for (const [osName, g] of byKey.entries()) {
      const sortedT = [...g.tsMap.keys()].sort((a, b) => a - b);
      const points: Points = {
        t: sortedT,
        v: sortedT.map((k) => g.tsMap.get(k) ?? 0),
      };
      const color = osColor(osName);
      out.push({
        os: osName,
        color,
        chartSeries: { points, color, fill: byKey.size === 1 },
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

  function togglePause() {
    paused = !paused;
    if (!paused) {
      to = Date.now() + clockOffset;
      poll();
    }
    schedule();
  }

  // --- series access ---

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
    if (s < 60) return `${s}秒前`;
    const m = Math.floor(s / 60);
    return `${m}分${(s % 60).toString().padStart(2, "0")}秒前`;
  }

  // --- GPUs ---

  interface GpuRow {
    dev: PerfDevice;
    util: Points;
    memUsed: Points;
    memTotal: number | undefined;
    power: Points;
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

  // --- system ---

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

  const C1 = "var(--perf-1)";
  const C2 = "var(--perf-2)";
  const C3 = "var(--perf-3)";
  const one = (points: Points, fill = true): ChartSeries[] => [{ points, color: C1, fill }];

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
</script>

<div class="perf-root mx-auto w-full max-w-[1600px] space-y-5 pb-8">
  <!-- header -->
  <Card.Root class="gap-0 py-0">
    <Card.Header class="flex flex-row flex-wrap items-center justify-between gap-3 px-4 py-3.5 sm:px-5">
      <div class="flex items-center gap-3">
        <span class="bg-primary/10 text-primary flex size-9 shrink-0 items-center justify-center rounded-xl border border-primary/20">
          <Gauge class="size-4.5" />
        </span>
        <div>
          <div class="flex items-baseline gap-2.5">
            <h2 class="text-base font-semibold text-foreground">性能监控</h2>
            {#if $hoverTime !== null}
              <span class="bg-muted text-muted-foreground rounded-full px-2 py-0.5 text-xs tabular-nums">
                {timeFmt.format($hoverTime)} · {ago($hoverTime)}
              </span>
            {/if}
          </div>
          <p class="text-muted-foreground mt-0.5 text-xs">
            实时采集 GPU、CPU、内存、网络与进程运行指标（悬停图表可同步查看任意时刻读数）。
          </p>
        </div>
      </div>
      <div class="flex items-center gap-2">
        <SegmentedControl items={WINDOWS} selected={$selectedWindow} onSelect={(i) => ($selectedWindow = i)} />
        <Button variant="outline" size="sm" onclick={togglePause} title={paused ? "恢复实时刷新" : "暂停实时刷新"}>
          {#if paused}
            <Play /> 已暂停
          {:else}
            <span class="relative mr-0.5 flex size-2">
              <span class="absolute inline-flex size-full animate-ping rounded-full bg-[var(--perf-1)] opacity-60"></span>
              <span class="relative inline-flex size-2 rounded-full bg-[var(--perf-1)]"></span>
            </span>
            实时
          {/if}
        </Button>
      </div>
    </Card.Header>
  </Card.Root>

  {#if !loaded}
    <Card.Root class="p-6 text-sm text-muted-foreground">加载中…</Card.Root>
  {:else if disabled}
    <Card.Root class="p-6 text-sm text-muted-foreground">
      性能监控已关闭（配置文件中设置了 <code>performance.disabled: true</code>）。
    </Card.Root>
  {:else}
    <!-- GPUs -->
    <section class="space-y-2">
      <div class="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h3 class="text-sm font-semibold uppercase tracking-wide text-muted-foreground">GPU</h3>
        {#if gpuRows.length}
          <span class="text-sm text-foreground">{gpuSummary.label}</span>
          {#if gpuSummary.mem}<span class="text-sm tabular-nums text-muted-foreground">{gpuSummary.mem}</span>{/if}
          {#if gpuSummary.power}<span class="text-sm tabular-nums text-muted-foreground">{gpuSummary.power}</span>{/if}
        {/if}
        {#if gpuOff}
          <span class="flex items-center gap-1 self-center text-xs text-muted-foreground" role="status">
            <PowerOff class="size-3.5" />
            未加载模型，GPU 监控已暂停
          </span>
        {/if}
      </div>

      {#if gpuRows.length === 0}
        {#if !gpuOff}
          <Card.Root class="p-4 text-sm text-muted-foreground">
            暂无 GPU 读数，请检查 llama-swap 日志中是否有监控器报错。
          </Card.Root>
        {/if}
      {:else}
        <Card.Root class="gap-0 py-0">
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
                    <span class="whitespace-nowrap text-sm font-semibold tabular-nums">{r.dev.index}</span>
                    <span class="break-words text-sm text-muted-foreground" title={r.dev.name}
                      >{shortGpuName(r.dev.name)}</span
                    >
                  </div>
                  <div class="truncate font-mono text-[10px] text-muted-foreground/70" title={r.dev.id}>
                    {r.dev.id}
                  </div>
                </div>

                {#if cols.util}
                  <div class="cell">
                    <div class="readout">
                      <span class="cell-label">利用率</span>
                      <span class="value">{fmtPct(gpuReadout(r, r.util))}<span class="unit">%</span></span>
                    </div>
                    <TimeChart series={one(r.util)} {from} {to} yMax={100} {maxGap} label="GPU 利用率" />
                  </div>
                {/if}
                {#if cols.mem}
                  {@const used = gpuReadout(r, r.memUsed)}
                  <div class="cell">
                    <div class="readout">
                      <span class="cell-label">显存</span>
                      <span class="value"
                        >{#if used === undefined}–{:else if r.memTotal}{formatUsedTotal(used, r.memTotal).replace(
                            / [GM]iB$/,
                            "",
                          )}<span class="unit">{r.memTotal >= 1024 ** 3 ? "GiB" : "MiB"}</span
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
                    />
                  </div>
                {/if}
                {#if cols.power}
                  <div class="cell">
                    <div class="readout">
                      <span class="cell-label">功耗</span>
                      <span class="value">{fmtNum(gpuReadout(r, r.power))}<span class="unit">W</span></span>
                    </div>
                    <TimeChart series={one(r.power)} {from} {to} yMax={powerMax} {maxGap} label="GPU 功耗" />
                  </div>
                {/if}
                {#if cols.temp}
                  <div class="cell">
                    <div class="readout">
                      <span class="cell-label">温度</span>
                      <span class="value"
                        >{fmtNum(gpuReadout(r, r.temp))}{#if cols.memTemp}<span class="value-2"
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
                    />
                  </div>
                {/if}
                {#if cols.fan}
                  <div class="cell">
                    <div class="readout">
                      <span class="cell-label">风扇</span>
                      <span class="value">{fmtPct(gpuReadout(r, r.fan))}<span class="unit">%</span></span>
                    </div>
                    <TimeChart series={one(r.fan, false)} {from} {to} yMax={100} {maxGap} label="GPU 风扇转速" />
                  </div>
                {/if}
              </div>
            {/each}
          </div>
        </Card.Root>
      {/if}
    </section>

    <!-- System -->
    <section class="space-y-2">
      <div class="flex flex-wrap items-baseline gap-x-3">
        <h3 class="text-sm font-semibold uppercase tracking-wide text-muted-foreground">系统资源</h3>
        {#if cpus.length}<span class="text-sm text-foreground">{cpus.length} 核心</span>{/if}
        {#if memTotal}<span class="text-sm text-muted-foreground">{formatBytes(memTotal)} 内存</span>{/if}
      </div>

      <div class="flex flex-col gap-3">
        {#if cpus.length}
          <Card.Root class="gap-2 p-4">
            <div class="flex flex-wrap items-baseline justify-between gap-2">
              <div class="flex items-baseline gap-4">
                <span class="text-sm font-medium">CPU</span>
                <span class="stat"><span class="value">{fmtPct(readout(cpuAvg))}<span class="unit">%</span></span> 平均</span>
                <span class="stat"
                  ><span class="value">{fmtPct(readout(cpuMax))}<span class="unit">%</span></span> 最繁忙核心</span
                >
              </div>
              <div class="flex items-center gap-3">
                {#if hoverCore !== null}
                  <span class="text-xs tabular-nums text-muted-foreground">
                    核心 {cpus[hoverCore]?.index}: {fmtPct(readout(corePts[hoverCore]))}%
                  </span>
                {/if}
                <span class="legend"><i class="swatch" style:background={C1}></i>平均</span>
                <span class="legend"><i style:background={C1}></i>最繁忙核心</span>
              </div>
            </div>
            <div class="chart-row">
              <div class="axis">
                <span class="top-0">100%</span>
                <span class="bottom-0">0</span>
              </div>
              <div class="min-w-0 flex-1">
                <TimeChart
                  series={[
                    { points: cpuMax, color: C1, thin: true },
                    { points: cpuAvg, color: C1, fill: true },
                  ]}
                  {from}
                  {to}
                  yMax={100}
                  height={40}
                  {maxGap}
                  label="CPU 平均及最繁忙核心利用率"
                />
              </div>
            </div>
            <div class="chart-row">
              <div class="axis">
                <span class="top-0">核心 0</span>
                <span class="bottom-0">{cpus.length - 1}</span>
              </div>
              <div class="min-w-0 flex-1">
                <CpuHeatmap cores={corePts} {from} {to} {maxGap} bind:hoverCore />
              </div>
            </div>
          </Card.Root>
        {/if}

        <Card.Root class="gap-2 p-4">
          <div class="flex flex-wrap items-baseline justify-between gap-2">
            <div class="flex items-baseline gap-4">
              <span class="text-sm font-medium">内存</span>
              <span class="stat">
                {#if memTotal && memBreakdown.used !== undefined}
                  <span class="value">{formatUsedTotal(memBreakdown.used, memTotal)}</span> 已用
                {:else}–{/if}
              </span>
            </div>
            <div class="flex flex-wrap items-center gap-x-3 gap-y-1 tabular-nums">
              <span class="legend" title="程序占用的内存，包括 llama-swap 及其运行的模型进程"
                ><i class="swatch" style:background={C1}></i>应用占用
                <span class="text-foreground"
                  >{memBreakdown.used === undefined ? "–" : formatBytes(memBreakdown.used)}</span
                ></span
              >
              {#if memCacheTop.t.length}
                <span
                  class="legend"
                  title="系统页面缓存及缓冲区，程序需要时可回收；使用 mmap 加载的模型文件会显示在此处。"
                  ><i class="swatch" style:background={C3}></i>缓存
                  <span class="text-foreground"
                    >{memBreakdown.cache === undefined ? "–" : formatBytes(memBreakdown.cache)}</span
                  ></span
                >
              {/if}
              <span class="legend" title="完全未被占用的空闲内存"
                ><i class="swatch swatch-empty"></i>空闲
                <span class="text-foreground"
                  >{memBreakdown.free === undefined ? "–" : formatBytes(memBreakdown.free)}</span
                ></span
              >
              {#if swapTotal}
                <span class="legend">交换分区 <span class="text-foreground">{#if readout(swapUsed) !== undefined}{formatUsedTotal(readout(swapUsed)!, swapTotal)}{:else}–{/if}</span></span>
              {/if}
            </div>
          </div>
          <div class="chart-row">
            <div class="axis">
              {#if memTotal}<span class="top-0">{formatBytes(memTotal)}</span>{/if}
              <span class="bottom-0">0</span>
            </div>
            <div class="min-w-0 flex-1">
              <TimeChart
                series={[
                  { points: memCacheTop, base: memUsed, color: C3, fill: true, fillOpacity: 0.3, thin: true },
                  { points: memUsed, color: C1, fill: true, fillOpacity: 0.35 },
                ]}
                {from}
                {to}
                yMax={memTotal ?? niceMax(maxOf(memUsed) ?? 1)}
                height={72}
                {maxGap}
                refs={memTotal ? [{ value: memTotal }] : []}
                label="应用与缓存内存占用"
              />
            </div>
          </div>
        </Card.Root>

        <!-- Windows has no load average -->
        {#if load1.t.length}
        <Card.Root class="gap-2 p-4">
          <div class="flex flex-wrap items-baseline justify-between gap-2">
            <div class="flex items-baseline gap-4">
              <span class="text-sm font-medium">系统负载</span>
              <span class="stat tabular-nums">
                <span class="value">{fmtNum(readout(load1), 2)}</span>
                {fmtNum(readout(load5), 2)} · {fmtNum(readout(load15), 2)}
              </span>
            </div>
            <div class="flex items-center gap-3">
              <span class="legend"><i style:background={C1}></i>1 分钟</span>
              <span class="legend"><i style:background={C2}></i>15 分钟</span>
            </div>
          </div>
          <div class="chart-row">
            <div class="axis">
              <span class="top-0">{loadMax}</span>
              <span class="bottom-0">0</span>
            </div>
            <div class="min-w-0 flex-1">
              <TimeChart
                series={[
                  { points: load15, color: C2, thin: true },
                  { points: load1, color: C1, fill: true },
                ]}
                {from}
                {to}
                yMax={loadMax}
                height={56}
                {maxGap}
                refs={cpus.length ? [{ value: cpus.length, label: `${cpus.length} 核心` }] : []}
                label="系统平均负载"
              />
            </div>
          </div>
        </Card.Root>
        {/if}

        <Card.Root class="gap-2 p-4">
          <div class="flex flex-wrap items-baseline justify-between gap-2">
            <div class="flex items-baseline gap-4">
              <span class="text-sm font-medium">网络吞吐</span>
              <span class="stat tabular-nums">
                <span class="value">↑ {readout(netSent) === undefined ? "–" : formatRate(readout(netSent)!)}</span>
                发送
              </span>
              <span class="stat tabular-nums">
                <span class="value">↓ {readout(netRecv) === undefined ? "–" : formatRate(readout(netRecv)!)}</span>
                接收
              </span>
            </div>
            <div class="flex items-center gap-3">
              <span class="legend"><i class="swatch" style:background={C2}></i>发送</span>
              <span class="legend"><i class="swatch" style:background={C1}></i>接收</span>
              <span class="legend">{nets.map((n) => n.name).join(", ")}</span>
            </div>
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
                  { points: netSent, color: C2, fill: true, fillTo: 0, fillOpacity: 0.3 },
                  { points: netRecvDown, color: C1, fill: true, fillTo: 0, fillOpacity: 0.3 },
                ]}
                {from}
                {to}
                yMin={-netMax}
                yMax={netMax}
                height={80}
                {maxGap}
                refs={[{ value: 0 }]}
                label="网络吞吐量（上方发送，下方接收）"
              />
            </div>
          </div>
        </Card.Root>

        {#if envInfo}
          <Card.Root class="gap-3 p-4">
            <div class="flex flex-wrap items-baseline justify-between gap-2">
              <span class="text-sm font-semibold">宿主环境与进程监控</span>
              <span class="text-xs text-muted-foreground">
                {osFamilyLabel(envInfo.os)} ({envInfo.arch}) · {environmentKindLabel(envInfo.environment)}{envInfo.environment_name ? ` (${envInfo.environment_name})` : ""}
                {#if envInfo.host.temp_celsius !== undefined}
                  · 温度 {envInfo.host.temp_celsius.toFixed(1)}°C
                {/if}
                {#if envInfo.host.mem_commit_used_bytes !== undefined && envInfo.host.mem_commit_limit_bytes}
                  · 提交内存 {formatUsedTotal(envInfo.host.mem_commit_used_bytes, envInfo.host.mem_commit_limit_bytes)} ({(envInfo.host.mem_commit_percent ?? 0).toFixed(0)}%)
                {/if}
              </span>
            </div>

            <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <div class="rounded-xl border border-border/70 bg-muted/25 p-3 text-xs">
                <div class="flex items-center justify-between gap-2">
                  <span class="font-medium text-foreground">llama-swap 主服务</span>
                  <span class="bg-muted text-muted-foreground rounded-full px-2 py-0.5 font-mono text-[11px]">PID {envInfo.server.pid}</span>
                </div>
                <div class="text-muted-foreground mt-1.5 font-semibold tabular-nums">
                  常驻内存 {envInfo.server.process_rss_bytes ? formatBytes(envInfo.server.process_rss_bytes) : formatBytes(envInfo.server.go_alloc_bytes)}
                  · CPU {(envInfo.server.process_cpu_percent ?? 0).toFixed(1)}%
                  · {envInfo.server.inflight_count} 个进行中请求
                </div>
              </div>
              {#each envInfo.models as mp (mp.model)}
                <div class="rounded-xl border border-border/70 bg-muted/25 p-3 text-xs">
                  <div class="flex items-center justify-between gap-2">
                    <span class="truncate font-medium text-foreground">{mp.model}</span>
                    <span class={`shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-medium ${modelStateBadgeClass(mp.state)}`}>
                      {modelStateLabel(mp.state)}
                    </span>
                  </div>
                  <div class="text-muted-foreground mt-1.5 tabular-nums">
                    PID {mp.pid || "-"} · 内存 {mp.rss_bytes ? formatBytes(mp.rss_bytes) : "-"} · CPU {(mp.cpu_percent ?? 0).toFixed(1)}% · {mp.inflight} 个进行中
                  </div>
                </div>
              {/each}
            </div>

            {#if envInfo.disks.length > 0}
              <div class="space-y-2 border-t pt-3">
                <div class="text-xs font-medium text-muted-foreground">磁盘存储</div>
                <div class="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {#each envInfo.disks as d (d.mount)}
                    <div class="rounded-md border p-2.5 text-xs">
                      <div class="flex items-center justify-between gap-2">
                        <span class="truncate font-mono font-medium" title={d.mount}>{d.mount}</span>
                        <span class="tabular-nums text-muted-foreground">{d.used_percent.toFixed(1)}%</span>
                      </div>
                      <div class="bg-muted mt-1.5 h-1.5 w-full overflow-hidden rounded-full">
                        <div
                          class="h-full bg-[var(--perf-1)]"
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
              <div class="space-y-2 border-t pt-3">
                <div class="text-xs font-medium text-muted-foreground">GPU 频率、P-State 与计算进程</div>
                <div class="grid gap-2 sm:grid-cols-2">
                  {#each envInfo.gpus as gpu (gpu.id)}
                    <div class="rounded-md border p-2.5 text-xs tabular-nums">
                      <div class="flex items-center justify-between gap-2">
                        <span class="font-medium">{gpu.name}</span>
                        <span class={gpu.throttled ? "font-semibold text-destructive" : "text-muted-foreground"}>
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
                      <span class="rounded border bg-muted/20 px-2 py-1 font-mono tabular-nums">
                        PID {gp.pid} · {gp.name.split(/[\\/]/).pop()} · {gp.used_mib.toFixed(0)} MiB
                      </span>
                    {/each}
                  </div>
                {/if}
              </div>
            {/if}
          </Card.Root>
        {/if}

        <Card.Root class="gap-3 p-4">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <span class="text-sm font-semibold">持久化历史与跨系统对比</span>
            <div class="flex flex-wrap items-center gap-2 text-xs">
              <Select.Root
                type="single"
                value={historyMetric}
                onValueChange={(v) => {
                  if (v) {
                    historyMetric = v;
                    void loadLongTermData();
                  }
                }}
              >
                <Select.Trigger size="sm" class="h-8 w-44 text-xs">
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
                  if (v) {
                    historyHours = Number(v);
                    void loadLongTermData();
                  }
                }}
              >
                <Select.Trigger size="sm" class="h-8 w-36 text-xs">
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
                  void loadLongTermData();
                }}
              >
                <Select.Trigger size="sm" class="h-8 w-28 text-xs">
                  {HISTORY_OS_LABELS[historyOS] ?? historyOS}
                </Select.Trigger>
                <Select.Content>
                  <Select.Item value="__all__">全部系统</Select.Item>
                  <Select.Item value="windows">Windows</Select.Item>
                  <Select.Item value="linux">Linux</Select.Item>
                  <Select.Item value="darwin">macOS</Select.Item>
                </Select.Content>
              </Select.Root>
            </div>
          </div>

          {#if historyParsed.series.length === 0}
            <p class="text-muted-foreground text-xs">
              当前时间窗口暂无持久化采样数据（启用后每 15 秒自动记录一次）。
            </p>
          {:else}
            <div class="flex flex-wrap items-center gap-3 text-xs">
              {#each historyParsed.series as item (item.os)}
                <span class="legend">
                  <i style:background={item.color}></i>{item.os}
                </span>
              {/each}
              <span class="text-muted-foreground ml-auto tabular-nums">
                最大值 {historyMetric.includes(".used") ? formatBytes(historyParsed.yMax) : historyParsed.yMax.toFixed(0)}
              </span>
            </div>
            <TimeChart
              series={historyParsed.series.map((s) => s.chartSeries)}
              from={historyParsed.from}
              to={historyParsed.to}
              yMax={historyParsed.yMax}
              height={72}
              maxGap={historyHours > 48 ? 7200_000 : historyHours > 2 ? 180_000 : 60_000}
              label="跨系统持久化指标曲线"
            />
          {/if}
        </Card.Root>

        <Card.Root class="gap-3 p-4">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <span class="text-sm font-medium">告警与运维事件</span>
            {#if alertsInfo}
              <span class="text-xs text-muted-foreground tabular-nums">
                5 分钟错误率: <span class={alertsInfo.err_rate_5m > 0 ? "font-semibold text-amber-500" : ""}>{alertsInfo.err_rate_5m.toFixed(1)}%</span>
                · 触发 {alertsInfo.active_count} / 共 {alertsInfo.rules.length} 条规则
              </span>
            {/if}
          </div>

          {#if alertsInfo && alertsInfo.rules.length > 0}
            <div class="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {#each alertsInfo.rules as rule (rule.name)}
                <div class={`rounded-md border p-2 text-xs ${rule.active ? "border-destructive/60 bg-destructive/10" : "bg-muted/15"}`}>
                  <div class="flex items-center justify-between gap-2">
                    <span class="font-medium">{rule.name}</span>
                    <span class={`rounded px-1.5 py-0.5 text-[0.65rem] font-semibold uppercase ${rule.active ? "bg-destructive text-destructive-foreground" : "bg-muted text-muted-foreground"}`}>
                      {rule.active ? "告警中" : "正常"}
                    </span>
                  </div>
                  <div class="text-muted-foreground mt-1 tabular-nums">
                    {rule.metric} {rule.op} {rule.threshold} ({rule.for_seconds}s)
                    {#if rule.value !== undefined} · 当前 {rule.value.toFixed(1)}{/if}
                  </div>
                </div>
              {/each}
            </div>
          {/if}

          {#if opsEvents.length === 0}
            <p class="text-muted-foreground text-xs">暂无运维事件记录。</p>
          {:else}
            <div class="max-h-56 divide-y overflow-y-auto rounded-xl border border-border/70 text-xs">
              {#each opsEvents as ev (ev.id || `${ev.timestamp}-${ev.event_type}-${ev.model}`)}
                <div class="flex flex-wrap items-baseline gap-2 px-3 py-2">
                  <span class="text-muted-foreground font-mono tabular-nums">{new Date(ev.timestamp).toLocaleTimeString()}</span>
                  <span class="bg-muted text-muted-foreground rounded-full px-2 py-0.5 text-[11px] font-medium">{opsEventTypeLabel(ev.event_type)}</span>
                  {#if ev.model}
                    <span class="font-medium">{ev.model}</span>
                  {/if}
                  <span class={`min-w-0 flex-1 truncate ${ev.severity === "error" ? "text-destructive" : ev.severity === "warn" ? "text-amber-500" : "text-muted-foreground"}`}>
                    {ev.detail}
                  </span>
                </div>
              {/each}
            </div>
          {/if}
        </Card.Root>
      </div>
    </section>
  {/if}
</div>

<style>
  .perf-root {
    /* categorical slots 1 and 2 of the dataviz palette */
    --perf-1: #257de0;
    --perf-2: #f47230;
    --perf-3: #00b894;
    --perf-grid: color-mix(in oklch, var(--foreground) 10%, transparent);
    --perf-ref: color-mix(in oklch, var(--foreground) 22%, transparent);
    --perf-cursor: color-mix(in oklch, var(--foreground) 45%, transparent);
  }
  :global(.dark) .perf-root {
    --perf-1: #338ced;
    --perf-2: #e76624;
    --perf-3: #00a888;
  }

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
    font-size: 0.7rem;
    font-weight: 400;
    color: var(--muted-foreground);
  }
  .stat {
    font-size: 0.75rem;
    color: var(--muted-foreground);
  }
  .legend {
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
    font-size: 0.7rem;
    font-weight: 400;
    color: var(--muted-foreground);
  }
  .legend i {
    display: inline-block;
    width: 0.6rem;
    height: 2px;
    border-radius: 1px;
  }
  .chart-row {
    display: flex;
    gap: 0.5rem;
  }
  .axis {
    position: relative;
    width: 3.75rem;
    flex-shrink: 0;
    font-size: 10px;
    line-height: 1;
    color: var(--muted-foreground);
    font-variant-numeric: tabular-nums;
  }
  .axis span {
    position: absolute;
    right: 0;
    white-space: nowrap;
  }
  .legend i.swatch {
    width: 0.55rem;
    height: 0.55rem;
    border-radius: 2px;
    opacity: 0.6;
  }
  .legend i.swatch-empty {
    opacity: 1;
    border: 1px solid var(--perf-ref);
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
