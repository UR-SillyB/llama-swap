<script lang="ts">
  import { onMount } from "svelte";
  import { getBenchmark, getDoctor, getHardware, refreshHardware, runBenchmark } from "../stores/api";
  import type { BenchmarkState, DoctorReport, HardwareAccelerator, HardwareSnapshot } from "../lib/types";
  import { formatCapacity } from "../lib/format";
  import { copyText } from "../lib/clipboard";
  import {
    acceleratorKindLabel,
    environmentKindLabel,
    formatInferenceCapacitySummary,
    inferenceTierLabel,
    localizeDoctorCheck,
    memoryKindLabel,
    osFamilyLabel,
  } from "../lib/localize";
  import {
    AlertTriangle,
    Check,
    CheckCircle2,
    Copy,
    Cpu,
    Gauge,
    HardDrive,
    Info,
    MemoryStick,
    Play,
    RefreshCw,
    Server,
    Stethoscope,
    XCircle,
  } from "@lucide/svelte";
  import { Button } from "$lib/components/ui/button/index.js";
  import * as Card from "$lib/components/ui/card/index.js";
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
      error = cause instanceof Error ? cause.message : "硬件检测不可用";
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
      error = cause instanceof Error ? cause.message : "刷新硬件信息失败";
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
      benchError = cause instanceof Error ? cause.message : "性能测速失败";
    } finally {
      benchRunning = false;
    }
  }

  function shown(value: string | number | null | undefined): string {
    return value === null || value === undefined || value === "" ? "未检测到" : String(value);
  }

  function osLabel(snapshot: HardwareSnapshot): string {
    return [snapshot.operating_system.name ?? osFamilyLabel(snapshot.operating_system.family), snapshot.operating_system.version]
      .filter(Boolean)
      .join(" ");
  }

  function systemLabel(snapshot: HardwareSnapshot): string {
    const device = [snapshot.system.vendor, snapshot.system.model].filter(Boolean).join(" ");
    if (!device) return "未检测到";
    return snapshot.system.family ? `${device} (${snapshot.system.family})` : device;
  }

  function acceleratorTitle(accelerator: HardwareAccelerator): string {
    return accelerator.model ?? `${acceleratorKindLabel(accelerator.kind)} ${accelerator.index + 1}`;
  }

  function environmentLabel(snapshot: HardwareSnapshot): string {
    return `${environmentKindLabel(snapshot.environment.kind)}${snapshot.environment.name ? ` (${snapshot.environment.name})` : ""}${snapshot.environment.version ? ` ${snapshot.environment.version}` : ""}`;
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
      `  类型: ${acceleratorKindLabel(accelerator.kind)}`,
      `  厂商: ${shown(accelerator.vendor)}`,
      `  架构: ${shown(accelerator.architecture)}`,
      `  显存: ${accelerator.memory.capacity_bytes ? formatCapacity(accelerator.memory.capacity_bytes) : "未检测到"} (${memoryKindLabel(accelerator.memory.kind)})`,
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

<div class="mx-auto flex w-full max-w-[1600px] flex-col gap-4 pb-8">
  <Card.Root class="gap-0 py-0">
    <Card.Header class="flex flex-row flex-wrap items-center justify-between gap-3 px-4 py-3.5 sm:px-5">
      <div class="flex items-center gap-3">
        <span class="bg-primary/10 text-primary flex size-9 shrink-0 items-center justify-center rounded-xl border border-primary/20">
          <Cpu class="size-4.5" />
        </span>
        <div>
          <h2 class="text-base font-semibold">硬件体检与基准测试</h2>
          <p class="text-muted-foreground mt-0.5 text-xs">
            主机硬件画像、加速设备识别、系统就绪度诊断以及算力吞吐测速。
          </p>
        </div>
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
    </Card.Header>
  </Card.Root>

  {#if benchError}
    <div class="border-destructive/40 bg-destructive/8 text-destructive rounded-xl border px-4 py-3 text-sm">{benchError}</div>
  {/if}

  {#if benchmark?.completed && benchmark.result}
    {@const b = benchmark.result}
    <Card.Root class="gap-0 py-0">
      <Card.Header class="flex flex-row items-center justify-between border-b border-border/70 px-4 py-3">
        <div class="flex items-center gap-2">
          <Gauge class="text-primary size-4" />
          <Card.Title class="text-sm font-semibold">机器性能体检结果</Card.Title>
          <span class="bg-primary/10 text-primary rounded-full px-2 py-0.5 text-[11px] font-medium">
            {inferenceTierLabel(b.inference_capacity.tier)}
          </span>
        </div>
        <span class="text-muted-foreground text-xs tabular-nums">耗时 {b.duration_ms} ms</span>
      </Card.Header>
      <Card.Content class="p-4">
        <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div class="bg-muted/35 border-border/60 rounded-xl border p-3.5">
            <div class="flex items-center justify-between text-xs text-muted-foreground">
              <span>CPU 算力 ({b.cpu.threads} 线程)</span>
              <Cpu class="size-3.5 opacity-70" />
            </div>
            <div class="mt-2 text-xl font-bold tracking-tight tabular-nums">
              {b.cpu.gflops_estimate.toFixed(2)} <span class="text-muted-foreground text-xs font-normal">GFLOPS</span>
            </div>
          </div>
          <div class="bg-muted/35 border-border/60 rounded-xl border p-3.5">
            <div class="flex items-center justify-between text-xs text-muted-foreground">
              <span>内存拷贝带宽</span>
              <MemoryStick class="size-3.5 opacity-70" />
            </div>
            <div class="mt-2 text-xl font-bold tracking-tight tabular-nums">
              {b.memory.bandwidth_gb_s.toFixed(2)} <span class="text-muted-foreground text-xs font-normal">GB/s</span>
            </div>
          </div>
          <div class="bg-muted/35 border-border/60 rounded-xl border p-3.5">
            <div class="flex items-center justify-between text-xs text-muted-foreground">
              <span>磁盘顺序读写</span>
              <HardDrive class="size-3.5 opacity-70" />
            </div>
            <div class="mt-2 text-sm font-bold tabular-nums">
              {#if b.disk.error}
                <span class="text-destructive">{b.disk.error}</span>
              {:else}
                写 {b.disk.write_mb_s.toFixed(0)} MB/s <span class="text-muted-foreground mx-1 font-normal">·</span> 读 {b.disk.read_mb_s.toFixed(0)} MB/s
              {/if}
            </div>
          </div>
          <div class="bg-muted/35 border-border/60 rounded-xl border p-3.5">
            <div class="flex items-center justify-between text-xs text-muted-foreground">
              <span>推荐本地模型规模</span>
              <Server class="size-3.5 opacity-70" />
            </div>
            <div class="mt-2 text-sm font-bold tabular-nums">
              Q4 最大约 {b.inference_capacity.recommended_max_q4_b.toFixed(0)}B <span class="text-muted-foreground mx-1 font-normal">·</span> Q8 约 {b.inference_capacity.recommended_max_q8_b.toFixed(0)}B
            </div>
          </div>
        </div>
        <p class="text-muted-foreground mt-3 text-xs">
          {formatInferenceCapacitySummary(b.inference_capacity)}
        </p>
      </Card.Content>
    </Card.Root>
  {/if}

  {#if doctor}
    <Card.Root class="gap-0 py-0">
      <Card.Header class="flex flex-row flex-wrap items-center justify-between gap-2 border-b border-border/70 px-4 py-3">
        <div class="flex flex-wrap items-center gap-2.5">
          <Stethoscope class="text-primary size-4" />
          <Card.Title class="text-sm font-semibold">系统就绪度自检</Card.Title>
          <div class="flex items-center gap-1.5 text-[11px] tabular-nums">
            <span class="rounded-full bg-emerald-500/12 px-2 py-0.5 font-medium text-emerald-700 dark:text-emerald-300">{doctor.summary.pass} 通过</span>
            {#if doctor.summary.warn > 0}
              <span class="rounded-full bg-amber-500/12 px-2 py-0.5 font-medium text-amber-700 dark:text-amber-300">{doctor.summary.warn} 警告</span>
            {/if}
            {#if doctor.summary.fail > 0}
              <span class="bg-destructive/12 text-destructive rounded-full px-2 py-0.5 font-medium">{doctor.summary.fail} 失败</span>
            {/if}
          </div>
        </div>
        <Button variant="outline" size="sm" class="h-7 text-xs" disabled={doctorRunning} onclick={handleRunDoctor}>
          <RefreshCw class={["mr-1 size-3", doctorRunning && "animate-spin"]} />
          {doctorRunning ? "检查中…" : "重新自检"}
        </Button>
      </Card.Header>
      <Card.Content class="grid gap-2.5 p-4 sm:grid-cols-2">
        {#each doctor.checks as rawChk (rawChk.id)}
          {@const chk = localizeDoctorCheck(rawChk)}
          {@const badgeClass =
            chk.status === "pass"
              ? "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300"
              : chk.status === "warn"
                ? "bg-amber-500/12 text-amber-700 dark:text-amber-300"
                : chk.status === "fail"
                  ? "bg-destructive/12 text-destructive"
                  : "bg-sky-500/12 text-sky-700 dark:text-sky-300"}
          <div class="border-border/70 bg-muted/20 rounded-xl border p-3 text-xs">
            <div class="flex items-center justify-between gap-2">
              <div class="flex items-center gap-1.5 font-semibold">
                {#if chk.status === "pass"}
                  <CheckCircle2 class="size-3.5 shrink-0 text-emerald-500" />
                {:else if chk.status === "warn"}
                  <AlertTriangle class="size-3.5 shrink-0 text-amber-500" />
                {:else if chk.status === "fail"}
                  <XCircle class="text-destructive size-3.5 shrink-0" />
                {:else}
                  <Info class="size-3.5 shrink-0 text-sky-500" />
                {/if}
                <span>{chk.localizedName}</span>
              </div>
              <span class={`rounded-full px-2 py-0.5 text-[11px] font-medium ${badgeClass}`}>
                {chk.status === "pass" ? "通过" : chk.status === "warn" ? "警告" : chk.status === "fail" ? "失败" : "提示"}
              </span>
            </div>
            {#if chk.localizedValue}
              <div class="mt-1.5 font-mono text-xs font-medium tabular-nums">{chk.localizedValue}</div>
            {/if}
            <p class="text-muted-foreground mt-1 leading-relaxed">{chk.localizedDetail}</p>
            {#if chk.localizedRecommendation}
              <p class="mt-1.5 rounded-md bg-amber-500/10 px-2 py-1 text-amber-700 dark:text-amber-300">
                建议：{chk.localizedRecommendation}
              </p>
            {/if}
          </div>
        {/each}
      </Card.Content>
    </Card.Root>
  {/if}

  {#if loading}
    <Card.Root class="p-6 text-sm text-muted-foreground">正在加载硬件画像…</Card.Root>
  {:else if error || !hardware}
    <Card.Root class="border-destructive/40 p-6">
      <h4 class="font-semibold text-destructive">硬件检测不可用</h4>
      <p class="mt-1 text-sm text-muted-foreground">{error || "启动时未能采集到硬件快照。"}</p>
    </Card.Root>
  {:else}
    <Tabs value="overview">
      <TabsList variant="line">
        <TabsTrigger value="overview">硬件概览</TabsTrigger>
        <TabsTrigger value="summary">纯文本摘要</TabsTrigger>
      </TabsList>

      <TabsContent value="overview" class="mt-4 space-y-4">
        <div class="grid gap-4 lg:grid-cols-2">
          <Card.Root class="gap-0 py-0">
            <Card.Header class="border-b border-border/70 px-4 py-3">
              <Card.Title class="text-sm font-semibold">系统信息</Card.Title>
            </Card.Header>
            <Card.Content class="p-4">
              <dl class="grid grid-cols-[minmax(7rem,auto)_1fr] gap-x-4 gap-y-2.5 text-sm">
                <dt class="text-muted-foreground">操作系统</dt><dd class="font-medium">{osLabel(hardware)}</dd>
                <dt class="text-muted-foreground">设备型号</dt><dd class="font-medium">{systemLabel(hardware)}</dd>
                <dt class="text-muted-foreground">内核版本</dt><dd class="font-mono text-xs">{shown(hardware.operating_system.kernel)}</dd>
                <dt class="text-muted-foreground">指令集架构</dt><dd class="font-mono text-xs">{hardware.architecture.name}</dd>
                <dt class="text-muted-foreground">运行环境</dt><dd>{environmentLabel(hardware)}</dd>
                <dt class="text-muted-foreground">系统内存</dt><dd class="font-semibold tabular-nums">{formatCapacity(hardware.memory.capacity_bytes)}</dd>
              </dl>
            </Card.Content>
          </Card.Root>

          <Card.Root class="gap-0 py-0">
            <Card.Header class="border-b border-border/70 px-4 py-3">
              <Card.Title class="text-sm font-semibold">处理器 (CPU)</Card.Title>
            </Card.Header>
            <Card.Content class="p-4">
              <dl class="grid grid-cols-[minmax(7rem,auto)_1fr] gap-x-4 gap-y-2.5 text-sm">
                <dt class="text-muted-foreground">型号</dt><dd class="font-medium">{shown(hardware.cpu.model)}</dd>
                <dt class="text-muted-foreground">厂商</dt><dd>{shown(hardware.cpu.vendor)}</dd>
                <dt class="text-muted-foreground">物理插槽</dt><dd class="tabular-nums">{shown(hardware.cpu.socket_count)}</dd>
                <dt class="text-muted-foreground">物理核心</dt><dd class="tabular-nums">{shown(hardware.cpu.physical_core_count)}</dd>
                <dt class="text-muted-foreground">逻辑线程</dt><dd class="tabular-nums">{shown(hardware.cpu.logical_thread_count)}</dd>
              </dl>
            </Card.Content>
          </Card.Root>
        </div>

        <Card.Root class="gap-0 py-0">
          <Card.Header class="flex flex-row items-center justify-between border-b border-border/70 px-4 py-3">
            <Card.Title class="text-sm font-semibold">加速设备 (GPU / NPU)</Card.Title>
            <span class="bg-muted text-muted-foreground rounded-full px-2 py-0.5 text-xs font-medium tabular-nums">
              共检测到 {hardware.accelerators.length} 个
            </span>
          </Card.Header>
          <Card.Content class="p-4">
            {#if hardware.accelerators.length === 0}
              <div class="bg-muted/25 text-muted-foreground rounded-xl border border-dashed py-8 text-center text-sm">
                未检测到或当前进程未暴露任何加速设备。
              </div>
            {:else}
              <div class="grid gap-3 lg:grid-cols-2 2xl:grid-cols-3">
                {#each hardware.accelerators as accelerator (accelerator.index)}
                  <article class="border-border/70 bg-muted/25 rounded-xl border p-3.5">
                    <div class="mb-3 flex items-start justify-between gap-2">
                      <div>
                        <h5 class="text-sm font-semibold">{acceleratorTitle(accelerator)}</h5>
                        <p class="text-muted-foreground mt-0.5 text-xs">
                          {shown(accelerator.vendor)} · {acceleratorKindLabel(accelerator.kind)}
                        </p>
                      </div>
                      <span class="bg-muted text-muted-foreground rounded-full px-2 py-0.5 font-mono text-[11px]">
                        #{accelerator.index}
                      </span>
                    </div>
                    <dl class="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-xs">
                      <dt class="text-muted-foreground">架构</dt><dd class="font-medium">{shown(accelerator.architecture)}</dd>
                      <dt class="text-muted-foreground">显存</dt>
                      <dd class="font-medium tabular-nums">
                        {accelerator.memory.capacity_bytes ? formatCapacity(accelerator.memory.capacity_bytes) : "未检测到"} ({memoryKindLabel(accelerator.memory.kind)})
                      </dd>
                      <dt class="text-muted-foreground">驱动</dt><dd>{driverLabel(accelerator)}</dd>
                      <dt class="text-muted-foreground">功耗</dt><dd class="tabular-nums">{powerLabel(accelerator)}</dd>
                    </dl>
                  </article>
                {/each}
              </div>
            {/if}
          </Card.Content>
        </Card.Root>
      </TabsContent>

      <TabsContent value="summary" class="mt-4">
        <Card.Root class="gap-3 p-4">
          <div class="flex items-center justify-between gap-4">
            <p class="text-sm text-muted-foreground">适合用于问题反馈或技术支持沟通的纯文本硬件摘要。</p>
            <Button variant="outline" size="sm" onclick={copySummary} title="复制硬件摘要">
              {#if copied}
                <Check /> 已复制
              {:else}
                <Copy /> 复制摘要
              {/if}
            </Button>
          </div>
          <textarea
            class="min-h-112 w-full resize-y rounded-xl border border-border/80 bg-muted/25 p-3.5 font-mono text-xs leading-5"
            aria-label="硬件文本摘要"
            readonly
            value={summary}
          ></textarea>
        </Card.Root>
      </TabsContent>
    </Tabs>
  {/if}
</div>
