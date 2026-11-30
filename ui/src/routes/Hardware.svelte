<script lang="ts">
  import { onMount } from "svelte";
  import { getBenchmark, getDoctor, getHardware, refreshHardware, runBenchmark } from "../stores/api";
  import type { BenchmarkState, DoctorReport, HardwareAccelerator, HardwareSnapshot } from "../lib/types";
  import { formatCapacity } from "../lib/format";
  import { copyText } from "../lib/clipboard";
  import { Check, Copy, Play, RefreshCw, Stethoscope } from "@lucide/svelte";
  import { Button } from "$lib/components/ui/button/index.js";
  import { Tabs, TabsContent, TabsList, TabsTrigger } from "$lib/components/ui/tabs/index.js";

  let hardware = $state<HardwareSnapshot | null>(null);
  let benchmark = $state<BenchmarkState | null>(null);
  let doctor = $state<DoctorReport | null>(null);
  let doctorRunning = $state(false);
  let loading = $state(true);
  let refreshing = $state(false);
  let benchRunning = $state(false);
  let benchError = $state("");
  let error = $state("");
  let copied = $state(false);

  onMount(async () => {
    try {
      const [hwSnap, benchState, docReport] = await Promise.all([
        getHardware(),
        getBenchmark().catch(() => null),
        getDoctor().catch(() => null),
      ]);
      hardware = hwSnap;
      benchmark = benchState;
      doctor = docReport;
    } catch (cause) {
      error = cause instanceof Error ? cause.message : "Hardware detection unavailable";
    } finally {
      loading = false;
    }
  });

  async function handleRunDoctor() {
    doctorRunning = true;
    try {
      doctor = await getDoctor();
    } catch (cause) {
      console.error(cause);
    } finally {
      doctorRunning = false;
    }
  }

  async function handleRefreshHardware() {
    refreshing = true;
    error = "";
    try {
      hardware = await refreshHardware();
    } catch (cause) {
      error = cause instanceof Error ? cause.message : "Hardware refresh failed";
    } finally {
      refreshing = false;
    }
  }

  async function handleRunBenchmark() {
    benchRunning = true;
    benchError = "";
    try {
      benchmark = await runBenchmark();
      if (benchmark.result?.hardware) {
        hardware = benchmark.result.hardware;
      }
    } catch (cause) {
      benchError = cause instanceof Error ? cause.message : "Benchmark failed";
    } finally {
      benchRunning = false;
    }
  }

  function shown(value: string | number | null | undefined): string {
    return value === null || value === undefined || value === "" ? "未检测到" : String(value);
  }

  function titleCase(value: string): string {
    return value.replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
  }

  function osLabel(snapshot: HardwareSnapshot): string {
    return [snapshot.operating_system.name ?? titleCase(snapshot.operating_system.family), snapshot.operating_system.version]
      .filter(Boolean)
      .join(" ");
  }

  function systemLabel(snapshot: HardwareSnapshot): string {
    const device = [snapshot.system.vendor, snapshot.system.model].filter(Boolean).join(" ");
    if (!device) return "未检测到";
    return snapshot.system.family ? `${device} (${snapshot.system.family})` : device;
  }

  function acceleratorTitle(accelerator: HardwareAccelerator): string {
    return accelerator.model ?? `${titleCase(accelerator.kind)} ${accelerator.index + 1}`;
  }

  function environmentLabel(snapshot: HardwareSnapshot): string {
    return `${titleCase(snapshot.environment.kind)}${snapshot.environment.name ? ` (${snapshot.environment.name})` : ""}${snapshot.environment.version ? ` ${snapshot.environment.version}` : ""}`;
  }

  function driverLabel(accelerator: HardwareAccelerator): string {
    return accelerator.driver
      ? [accelerator.driver.name, accelerator.driver.version].filter(Boolean).join(" ") || "未检测到"
      : "未检测到";
  }

  function powerLabel(accelerator: HardwareAccelerator): string {
    if (accelerator.power_limit_watts !== null) return `${accelerator.power_limit_watts} W`;
    if (accelerator.nominal_power_watts !== null) return `${accelerator.nominal_power_watts} W (标称 SoC 功耗)`;
    return "未检测到";
  }

  function acceleratorSummary(accelerator: HardwareAccelerator): string[] {
    return [
      `加速卡 ${accelerator.index + 1}: ${acceleratorTitle(accelerator)}`,
      `  类型: ${titleCase(accelerator.kind)}`,
      `  厂商: ${shown(accelerator.vendor)}`,
      `  架构: ${shown(accelerator.architecture)}`,
      `  显存: ${accelerator.memory.capacity_bytes ? formatCapacity(accelerator.memory.capacity_bytes) : "未检测到"} (${titleCase(accelerator.memory.kind)})`,
      `  驱动: ${driverLabel(accelerator)}`,
      `  功耗: ${powerLabel(accelerator)}`,
    ];
  }

  function hardwareSummary(snapshot: HardwareSnapshot): string {
    const acceleratorLines = snapshot.accelerators.length === 0
      ? ["未检测到或当前进程未暴露任何加速设备。"]
      : snapshot.accelerators.flatMap((accelerator, index) => [
          ...(index > 0 ? [""] : []),
          ...acceleratorSummary(accelerator),
        ]);

    return [
      "硬件概览",
      "",
      "系统",
      `  操作系统: ${osLabel(snapshot)}`,
      `  设备: ${systemLabel(snapshot)}`,
      `  内核: ${shown(snapshot.operating_system.kernel)}`,
      `  架构: ${snapshot.architecture.name}`,
      `  运行环境: ${environmentLabel(snapshot)}`,
      `  系统内存: ${formatCapacity(snapshot.memory.capacity_bytes)}`,
      "",
      "CPU",
      `  型号: ${shown(snapshot.cpu.model)}`,
      `  厂商: ${shown(snapshot.cpu.vendor)}`,
      `  插槽数: ${shown(snapshot.cpu.socket_count)}`,
      `  物理核心: ${shown(snapshot.cpu.physical_core_count)}`,
      `  逻辑线程: ${shown(snapshot.cpu.logical_thread_count)}`,
      "",
      `加速设备 (${snapshot.accelerators.length})`,
      ...acceleratorLines,
    ].join("\n");
  }

  let summary = $derived(hardware ? hardwareSummary(hardware) : "");

  async function copySummary() {
    if (await copyText(summary)) {
      copied = true;
      window.setTimeout(() => (copied = false), 2000);
    }
  }
</script>

<div class="p-2">
  <div class="mt-4 mb-4 flex flex-wrap items-start justify-between gap-3">
    <div>
      <h3 class="text-lg font-semibold">硬件信息</h3>
      <p class="text-sm text-muted-foreground">
        主机硬件画像、加速卡识别与本机算力及吞吐基准测试。
      </p>
    </div>
    <div class="flex items-center gap-2">
      <Button variant="outline" size="sm" disabled={refreshing || loading} onclick={handleRefreshHardware}>
        <RefreshCw class={["mr-1.5 size-3.5", refreshing && "animate-spin"]} />
        {refreshing ? "检测中…" : "重新检测"}
      </Button>
      <Button size="sm" disabled={benchRunning || loading} onclick={handleRunBenchmark}>
        <Play class="mr-1.5 size-3.5" />
        {benchRunning ? "测速中…" : "运行性能测速"}
      </Button>
    </div>
  </div>

  {#if benchError}
    <div class="mb-4 rounded-lg border border-destructive/50 p-3 text-sm text-destructive">{benchError}</div>
  {/if}

  {#if benchmark?.completed && benchmark.result}
    {@const b = benchmark.result}
    <section class="mb-4 rounded-lg border p-4">
      <div class="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h4 class="text-sm font-semibold text-muted-foreground">机器性能体检</h4>
        <span class="text-xs text-muted-foreground tabular-nums">耗时 {b.duration_ms} ms</span>
      </div>
      <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div class="rounded-md border bg-muted/20 p-3">
          <div class="text-xs text-muted-foreground">CPU 算力 ({b.cpu.threads} 线程)</div>
          <div class="mt-1 text-lg font-semibold tabular-nums">{b.cpu.gflops_estimate.toFixed(2)} GFLOPS</div>
        </div>
        <div class="rounded-md border bg-muted/20 p-3">
          <div class="text-xs text-muted-foreground">内存带宽</div>
          <div class="mt-1 text-lg font-semibold tabular-nums">{b.memory.bandwidth_gb_s.toFixed(2)} GB/s</div>
        </div>
        <div class="rounded-md border bg-muted/20 p-3">
          <div class="text-xs text-muted-foreground">磁盘顺序读写</div>
          <div class="mt-1 text-sm font-semibold tabular-nums">
            {#if b.disk.error}
              {b.disk.error}
            {:else}
              写 {b.disk.write_mb_s.toFixed(0)} MB/s · 读 {b.disk.read_mb_s.toFixed(0)} MB/s
            {/if}
          </div>
        </div>
        <div class="rounded-md border bg-muted/20 p-3">
          <div class="text-xs text-muted-foreground">本地大模型分级 ({b.inference_capacity.tier})</div>
          <div class="mt-1 text-sm font-semibold tabular-nums">
            最大 Q4 约 {b.inference_capacity.recommended_max_q4_b.toFixed(0)}B · Q8 约 {b.inference_capacity.recommended_max_q8_b.toFixed(0)}B
          </div>
        </div>
      </div>
      <p class="mt-2 text-xs text-muted-foreground">{b.inference_capacity.summary}</p>
    </section>
  {/if}

  {#if doctor}
    <section class="mb-4 rounded-lg border p-4">
      <div class="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div class="flex items-center gap-2">
          <Stethoscope class="size-4 text-muted-foreground" />
          <h4 class="text-sm font-semibold text-muted-foreground">系统就绪度自检 (Doctor)</h4>
          <span class="text-xs text-muted-foreground tabular-nums">
            {doctor.summary.pass} 通过 · {doctor.summary.warn} 警告 · {doctor.summary.fail} 失败
          </span>
        </div>
        <Button variant="outline" size="sm" class="h-7 text-xs" disabled={doctorRunning} onclick={handleRunDoctor}>
          <RefreshCw class={["mr-1 size-3", doctorRunning && "animate-spin"]} />
          {doctorRunning ? "检查中…" : "重新体检"}
        </Button>
      </div>
      <div class="grid gap-2 sm:grid-cols-2">
        {#each doctor.checks as chk (chk.id)}
          {@const badgeClass =
            chk.status === "pass"
              ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
              : chk.status === "warn"
                ? "bg-amber-500/15 text-amber-600 dark:text-amber-400"
                : chk.status === "fail"
                  ? "bg-destructive/15 text-destructive"
                  : "bg-muted text-muted-foreground"}
          <div class="rounded-md border bg-muted/15 p-2.5 text-xs">
            <div class="flex items-center justify-between gap-2">
              <span class="font-medium">{chk.name}</span>
              <span class={`rounded px-1.5 py-0.5 text-[0.65rem] font-semibold uppercase ${badgeClass}`}>
                {chk.status === "pass" ? "通过" : chk.status === "warn" ? "警告" : chk.status === "fail" ? "失败" : chk.status}
              </span>
            </div>
            {#if chk.value}
              <div class="mt-1 font-mono text-[0.75rem] font-medium tabular-nums">{chk.value}</div>
            {/if}
            <p class="text-muted-foreground mt-1">{chk.detail}</p>
            {#if chk.recommendation}
              <p class="mt-1 text-amber-600 dark:text-amber-400">建议: {chk.recommendation}</p>
            {/if}
          </div>
        {/each}
      </div>
    </section>
  {/if}

  {#if loading}
    <div class="rounded-lg border p-6 text-sm text-muted-foreground">正在加载硬件画像…</div>
  {:else if error || !hardware}
    <div class="rounded-lg border border-destructive/50 p-6">
      <h4 class="font-semibold">硬件检测不可用</h4>
      <p class="mt-1 text-sm text-muted-foreground">{error || "启动时未能采集到硬件快照。"}</p>
    </div>
  {:else}
    <Tabs value="overview">
      <TabsList variant="line">
        <TabsTrigger value="overview">概览</TabsTrigger>
        <TabsTrigger value="summary">纯文本</TabsTrigger>
      </TabsList>

      <TabsContent value="overview" class="mt-4">
        <div class="grid gap-4 lg:grid-cols-2">
          <section class="rounded-lg border p-4">
            <h4 class="mb-3 text-sm font-semibold text-muted-foreground">系统</h4>
            <dl class="grid grid-cols-[minmax(8rem,auto)_1fr] gap-x-4 gap-y-2 text-sm">
              <dt class="text-muted-foreground">操作系统</dt><dd>{osLabel(hardware)}</dd>
              <dt class="text-muted-foreground">设备型号</dt><dd>{systemLabel(hardware)}</dd>
              <dt class="text-muted-foreground">内核版本</dt><dd>{shown(hardware.operating_system.kernel)}</dd>
              <dt class="text-muted-foreground">指令集架构</dt><dd>{hardware.architecture.name}</dd>
              <dt class="text-muted-foreground">运行环境</dt><dd>{environmentLabel(hardware)}</dd>
              <dt class="text-muted-foreground">系统内存</dt><dd>{formatCapacity(hardware.memory.capacity_bytes)}</dd>
            </dl>
          </section>

          <section class="rounded-lg border p-4">
            <h4 class="mb-3 text-sm font-semibold text-muted-foreground">处理器 (CPU)</h4>
            <dl class="grid grid-cols-[minmax(8rem,auto)_1fr] gap-x-4 gap-y-2 text-sm">
              <dt class="text-muted-foreground">型号</dt><dd>{shown(hardware.cpu.model)}</dd>
              <dt class="text-muted-foreground">厂商</dt><dd>{shown(hardware.cpu.vendor)}</dd>
              <dt class="text-muted-foreground">物理插槽</dt><dd>{shown(hardware.cpu.socket_count)}</dd>
              <dt class="text-muted-foreground">物理核心</dt><dd>{shown(hardware.cpu.physical_core_count)}</dd>
              <dt class="text-muted-foreground">逻辑线程</dt><dd>{shown(hardware.cpu.logical_thread_count)}</dd>
            </dl>
          </section>
        </div>

        <section class="mt-4 rounded-lg border p-4">
          <div class="mb-3 flex items-baseline justify-between gap-4">
            <h4 class="text-sm font-semibold text-muted-foreground">加速设备 (GPU / NPU)</h4>
            <span class="text-xs text-muted-foreground">共检测到 {hardware.accelerators.length} 个</span>
          </div>
          {#if hardware.accelerators.length === 0}
            <p class="text-sm text-muted-foreground">未检测到或当前进程未暴露任何加速设备。</p>
          {:else}
            <div class="grid gap-3 lg:grid-cols-2 2xl:grid-cols-3">
              {#each hardware.accelerators as accelerator (accelerator.index)}
                <article class="rounded-md border bg-muted/20 p-3">
                  <div class="mb-3">
                    <h5 class="font-medium">{acceleratorTitle(accelerator)}</h5>
                    <p class="text-xs text-muted-foreground">{shown(accelerator.vendor)} · {titleCase(accelerator.kind)}</p>
                  </div>
                  <dl class="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 text-sm">
                    <dt class="text-muted-foreground">架构</dt><dd>{shown(accelerator.architecture)}</dd>
                    <dt class="text-muted-foreground">显存</dt>
                    <dd>{accelerator.memory.capacity_bytes ? formatCapacity(accelerator.memory.capacity_bytes) : "未检测到"} ({titleCase(accelerator.memory.kind)})</dd>
                    <dt class="text-muted-foreground">驱动</dt><dd>{driverLabel(accelerator)}</dd>
                    <dt class="text-muted-foreground">功耗</dt>
                    <dd>{powerLabel(accelerator)}</dd>
                  </dl>
                </article>
              {/each}
            </div>
          {/if}
        </section>
      </TabsContent>

      <TabsContent value="summary" class="mt-4">
        <section class="rounded-lg border p-4">
          <div class="mb-3 flex items-center justify-between gap-4">
            <p class="text-sm text-muted-foreground">适合用于问题反馈或技术支持沟通的纯文本硬件摘要。</p>
            <Button variant="outline" size="sm" onclick={copySummary} title="复制硬件摘要">
              {#if copied}
                <Check /> 已复制
              {:else}
                <Copy /> 复制
              {/if}
            </Button>
          </div>
          <textarea
            class="min-h-112 w-full resize-y rounded-md border bg-muted/20 p-3 font-mono text-sm leading-5"
            aria-label="硬件文本摘要"
            readonly
            value={summary}
          ></textarea>
        </section>
      </TabsContent>
    </Tabs>
  {/if}
</div>
