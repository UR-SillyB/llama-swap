<script lang="ts">
  import { link } from "svelte-spa-router";
  import {
    CircleCheck,
    Cpu,
    Gauge,
    HardDrive,
    Info,
    Loader2,
    MemoryStick,
    Play,
    RefreshCw,
    Server,
    TriangleAlert,
    XCircle,
  } from "@lucide/svelte";
  import { Button } from "$lib/components/ui/button/index.js";
  import { toast } from "../stores/toast.js";
  import {
    getBenchmark,
    getDoctor,
    getHardware,
    performanceEnabled,
    refreshHardware,
    runBenchmark,
  } from "../stores/api";
  import { connectionState } from "../stores/theme";
  import {
    CodeBlock,
    ErrorState,
    KeyValueList,
    PageContainer,
    PageHeader,
    Panel,
    SkeletonRows,
    SkeletonStat,
    StatCard,
    StatusBadge,
  } from "../components/kit/index.js";
  import RelativeTime from "../components/shell/RelativeTime.svelte";
  import type { BenchmarkState, DoctorCheck, HardwareSnapshot } from "../lib/types";
  import { formatAbsoluteTime, formatCapacity } from "../lib/format";
  import {
    acceleratorKindLabel,
    environmentKindLabel,
    formatInferenceCapacitySummary,
    inferenceTierLabel,
    localizeDoctorCheck,
    memoryKindLabel,
    osFamilyLabel,
  } from "../lib/localize";
  import { createResource } from "../lib/resource";

  interface Props {
    /** Rendered inside 算力与监控 › 硬件体检, without a second page title. */
    embedded?: boolean;
  }

  let { embedded = false }: Props = $props();

  // 数据缓存 5 分钟（ui-redesign 8.3）：5 分钟内离开再进入不重新请求；
  // "刷新"与"重新体检"按钮强制刷新。
  const STALE_MS = 5 * 60_000;
  const hardwareRes = createResource<HardwareSnapshot>("hardware", () => getHardware(), { staleMs: STALE_MS });
  const benchmarkRes = createResource<BenchmarkState>("benchmark", () => getBenchmark(), { staleMs: STALE_MS });
  const doctorRes = createResource("doctor", () => getDoctor(), { staleMs: STALE_MS });

  // 测速完成后立即展示 POST 返回的新结果，并在后台同步资源缓存。
  let benchOverride = $state<BenchmarkState | null>(null);
  let hardwareOverride = $state<HardwareSnapshot | null>(null);

  let benchStarting = $state(false);
  let hardwareRefreshing = $state(false);

  const benchmark = $derived(benchOverride ?? $benchmarkRes.data ?? null);
  const hardware = $derived(hardwareOverride ?? $hardwareRes.data ?? null);
  const benchRunning = $derived(Boolean(benchmark?.running) || benchStarting);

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

  function environmentLabel(snapshot: HardwareSnapshot): string {
    return `${environmentKindLabel(snapshot.environment.kind)}${snapshot.environment.name ? ` (${snapshot.environment.name})` : ""}${snapshot.environment.version ? ` ${snapshot.environment.version}` : ""}`;
  }

  function acceleratorTitle(accelerator: HardwareSnapshot["accelerators"][number]): string {
    return accelerator.model ?? `${acceleratorKindLabel(accelerator.kind)} ${accelerator.index + 1}`;
  }

  function driverLabel(accelerator: HardwareSnapshot["accelerators"][number]): string {
    return accelerator.driver
      ? [accelerator.driver.name, accelerator.driver.version].filter(Boolean).join(" ") || "未检测到"
      : "未检测到";
  }

  function powerLabel(accelerator: HardwareSnapshot["accelerators"][number]): string {
    if (accelerator.power_limit_watts !== null) return `${accelerator.power_limit_watts} W`;
    if (accelerator.nominal_power_watts !== null) return `${accelerator.nominal_power_watts} W (标称 SoC 功耗)`;
    return "未检测到";
  }

  function acceleratorSummary(accelerator: HardwareSnapshot["accelerators"][number]): string[] {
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

  const systemItems = $derived.by(() => {
    if (!hardware) return [];
    return [
      { label: "设备型号", value: systemLabel(hardware) },
      { label: "指令集架构", value: hardware.architecture.name, mono: true },
      { label: "运行环境", value: environmentLabel(hardware) },
      { label: "CPU 型号", value: shown(hardware.cpu.model), mono: true },
      { label: "CPU 厂商", value: shown(hardware.cpu.vendor) },
      { label: "插槽 / 核心 / 线程", value: `${shown(hardware.cpu.socket_count)} / ${shown(hardware.cpu.physical_core_count)} / ${shown(hardware.cpu.logical_thread_count)}` },
    ];
  });

  const memoryOsItems = $derived.by(() => {
    if (!hardware) return [];
    return [
      { label: "操作系统", value: osLabel(hardware) },
      { label: "内核版本", value: shown(hardware.operating_system.kernel), mono: true },
      { label: "系统内存", value: formatCapacity(hardware.memory.capacity_bytes) },
      { label: "采集时间", value: formatAbsoluteTime(hardware.captured_at) },
    ];
  });

  async function handleRefresh(): Promise<void> {
    hardwareRefreshing = true;
    try {
      // 保留原有的服务端重新采集行为，再让缓存资源同步到最新快照。
      const [snapshot] = await Promise.all([refreshHardware(), benchmarkRes.refresh(true)]);
      hardwareOverride = snapshot;
      void hardwareRes.refresh(true);
      if ($benchmarkRes.error) toast.error(`刷新测速结果失败：${$benchmarkRes.error.message}`);
      else toast.success("硬件信息已刷新");
    } catch (cause) {
      toast.error(cause instanceof Error ? `刷新硬件信息失败：${cause.message}` : "刷新硬件信息失败");
    } finally {
      hardwareRefreshing = false;
    }
  }

  async function handleDoctor(): Promise<void> {
    await doctorRes.refresh(true);
    if ($doctorRes.error) toast.error(`重新体检失败：${$doctorRes.error.message}`);
  }

  async function handleBenchmark(): Promise<void> {
    benchStarting = true;
    try {
      const state = await runBenchmark();
      benchOverride = state;
      if (state.result?.hardware) {
        hardwareOverride = state.result.hardware;
        // 后台同步缓存：离开页面 5 分钟内再进入也能看到测速后的快照。
        void hardwareRes.refresh(true);
      }
      void benchmarkRes.refresh(true);
      toast.success("性能测速完成");
    } catch (cause) {
      toast.error(cause instanceof Error ? `性能测速失败：${cause.message}` : "性能测速失败");
    } finally {
      benchStarting = false;
    }
  }

  const checkIcons: Record<DoctorCheck["status"], typeof CircleCheck> = {
    pass: CircleCheck,
    warn: TriangleAlert,
    fail: XCircle,
    info: Info,
  };

  const checkIconClasses: Record<DoctorCheck["status"], string> = {
    pass: "text-success",
    warn: "text-warning",
    fail: "text-destructive",
    info: "text-info",
  };

  const checkStatusLabels: Record<DoctorCheck["status"], string> = {
    pass: "通过",
    warn: "警告",
    fail: "失败",
    info: "提示",
  };
</script>

<PageContainer layout="dashboard">
  <PageHeader
    title={embedded ? "硬件详情" : "硬件体检"}
    description={embedded ? undefined : "主机硬件画像、加速设备识别、系统就绪度诊断以及算力吞吐测速。"}
    icon={Cpu}
    compact={embedded}
  >
    {#snippet meta()}
      {#if $connectionState === "disconnected"}
        <StatusBadge tone="neutral" size="sm">数据可能已过期</StatusBadge>
      {/if}
      {#if hardwareRefreshing || $hardwareRes.refreshing || $benchmarkRes.refreshing}
        <span class="inline-flex items-center gap-1.5">
          <Loader2 class="size-3.5 animate-spin" aria-hidden="true" />
          正在刷新…
        </span>
      {:else if hardware}
        <span>采集于 <RelativeTime ts={hardware.captured_at} /></span>
      {/if}
    {/snippet}
    {#snippet actions()}
      <Button variant="outline" size="sm" disabled={hardwareRefreshing || $hardwareRes.refreshing} onclick={handleRefresh}>
        <RefreshCw class="size-3.5" />
        刷新
      </Button>
      <Button size="sm" disabled={benchRunning} onclick={handleBenchmark}>
        {#if benchRunning}
          <Loader2 class="size-3.5 animate-spin" />
        {:else}
          <Play class="size-3.5" />
        {/if}
        {benchRunning ? "测速中…" : "性能测速"}
      </Button>
    {/snippet}
  </PageHeader>

  {#if $benchmarkRes.data === undefined && $benchmarkRes.loading}
    <div class="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <SkeletonStat />
      <SkeletonStat />
      <SkeletonStat />
      <SkeletonStat />
    </div>
  {:else if benchmark?.result}
    {@const b = benchmark.result}
    {@const cap = b.inference_capacity}
    <div class="flex flex-col gap-2">
      <div class="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="CPU 算力"
          value={b.cpu.gflops_estimate.toFixed(2)}
          unit="GFLOPS"
          icon={Cpu}
          hint={`${b.cpu.threads} 线程 · 耗时 ${(b.cpu.duration_ms / 1000).toFixed(2)} s`}
        />
        <StatCard
          label="内存拷贝带宽"
          value={b.memory.bandwidth_gb_s.toFixed(2)}
          unit="GB/s"
          icon={MemoryStick}
          hint={`缓冲 ${formatCapacity(b.memory.buffer_bytes)}`}
        />
        {#if b.disk.error}
          <StatCard label="磁盘顺序读写" value="未完成" tone="destructive" icon={HardDrive} hint={b.disk.error} />
        {:else}
          <StatCard
            label="磁盘顺序读写"
            value={b.disk.write_mb_s.toFixed(0)}
            unit="MB/s 写"
            icon={HardDrive}
            hint={`顺序读 ${b.disk.read_mb_s.toFixed(0)} MB/s`}
          />
        {/if}
        <StatCard label="推荐本地模型规模" value={cap.recommended_max_q4_b.toFixed(0)} unit="B (Q4)" icon={Server} tone="brand">
          {#snippet hint()}
            <span>Q8 约 {cap.recommended_max_q8_b.toFixed(0)}B · <a href="/models" use:link class="text-primary hover:underline">查看模型 →</a></span>
          {/snippet}
        </StatCard>
      </div>
      <div class="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
        <span class="text-muted-foreground">
          {inferenceTierLabel(cap.tier)} · {formatInferenceCapacitySummary(cap)} · 测速耗时 {b.duration_ms} ms
        </span>
        {#if $performanceEnabled}
          <a href="/performance" use:link class="text-primary hover:underline">在性能监控中查看实时指标 →</a>
        {/if}
      </div>
    </div>
  {:else if $benchmarkRes.error}
    <Panel title="推理容量">
      <ErrorState
        title="测速结果不可用"
        message={`加载测速结果失败：${$benchmarkRes.error.message}`}
        onretry={() => void benchmarkRes.refresh(true)}
      />
    </Panel>
  {:else}
    <Panel>
      <div class="flex flex-col items-center gap-2 px-4 py-8 text-center">
        <Gauge class="text-subtle-foreground size-10" aria-hidden="true" />
        <div class="text-sm font-medium">还没有测速结果</div>
        <div class="text-muted-foreground max-w-sm text-xs">
          运行一次测速来估算 CPU 算力、内存带宽、磁盘读写和推荐的本地模型规模。
        </div>
        <div class="mt-1">
          <Button size="sm" disabled={benchRunning} onclick={handleBenchmark}>
            {#if benchRunning}
              <Loader2 class="size-3.5 animate-spin" />
            {:else}
              <Play class="size-3.5" />
            {/if}
            {benchRunning ? "测速中…" : "性能测速"}
          </Button>
        </div>
      </div>
    </Panel>
  {/if}

  <Panel title="体检" description="系统就绪度自检：内存、交换分区、磁盘空间、监听端口等。">
    {#snippet actions()}
      {#if $doctorRes.data}
        {@const s = $doctorRes.data.summary}
        <span class="flex flex-wrap items-center gap-2.5 text-xs tabular-nums">
          <span class="text-success-fg inline-flex items-center gap-1">
            <CircleCheck class="size-3.5" aria-hidden="true" />
            {s.pass} 通过
          </span>
          <span class="text-warning-fg inline-flex items-center gap-1">
            <TriangleAlert class="size-3.5" aria-hidden="true" />
            {s.warn} 警告
          </span>
          <span class="text-destructive-fg inline-flex items-center gap-1">
            <XCircle class="size-3.5" aria-hidden="true" />
            {s.fail} 失败
          </span>
        </span>
      {/if}
      {#if $doctorRes.refreshing || $doctorRes.loading}
        <Loader2 class="text-muted-foreground size-3.5 animate-spin" aria-hidden="true" />
      {/if}
      <Button variant="outline" size="sm" disabled={$doctorRes.refreshing || $doctorRes.loading} onclick={handleDoctor}>
        <RefreshCw class="size-3.5" />
        重新体检
      </Button>
    {/snippet}

    {#if $doctorRes.error && !$doctorRes.data}
      <ErrorState message={`体检失败：${$doctorRes.error.message}`} onretry={handleDoctor} />
    {:else if !$doctorRes.data && $doctorRes.loading}
      <SkeletonRows rows={4} />
    {:else if $doctorRes.data}
      {#if $doctorRes.data.checks.length === 0}
        <p class="text-muted-foreground text-sm">没有可用的检查项。</p>
      {:else}
        <div class="grid gap-x-6 gap-y-4 sm:grid-cols-2">
          {#each $doctorRes.data.checks as rawChk (rawChk.id)}
            {@const chk = localizeDoctorCheck(rawChk)}
            {@const Icon = checkIcons[chk.status]}
            <div class="min-w-0">
              <div class="flex items-center gap-1.5">
                <Icon class={`size-4 shrink-0 ${checkIconClasses[chk.status]}`} aria-hidden="true" />
                <span class="truncate text-sm font-medium">{chk.localizedName}</span>
                <span class={`shrink-0 text-xs ${checkIconClasses[chk.status]}`}>{checkStatusLabels[chk.status]}</span>
              </div>
              {#if chk.localizedValue}
                <div class="mt-1 font-mono text-xs tabular-nums">{chk.localizedValue}</div>
              {/if}
              <p class="text-muted-foreground mt-1 text-xs leading-relaxed">{chk.localizedDetail}</p>
              {#if chk.localizedRecommendation}
                <p class="text-warning-fg mt-1.5 text-xs">建议：{chk.localizedRecommendation}</p>
              {/if}
              {#if chk.status === "warn" || chk.status === "fail"}
                <a href="/logs" use:link class="mt-1 inline-flex items-center gap-1 text-xs text-primary hover:underline">
                  查看日志 <span aria-hidden="true">→</span>
                </a>
              {/if}
            </div>
          {/each}
        </div>
      {/if}
    {/if}
  </Panel>

  {#if $hardwareRes.error && !hardware}
    <Panel title="系统">
      <ErrorState
        title="硬件检测不可用"
        message={`加载硬件信息失败：${$hardwareRes.error.message}`}
        onretry={() => void hardwareRes.refresh(true)}
      />
    </Panel>
  {:else if !hardware}
    <div class="grid gap-4 lg:grid-cols-2">
      <Panel title="系统"><SkeletonRows rows={5} /></Panel>
      <Panel title="内存与操作系统"><SkeletonRows rows={4} /></Panel>
    </div>
  {:else if hardware}
    <div class="grid gap-4 lg:grid-cols-2">
      <Panel title="系统">
        <KeyValueList items={systemItems} />
      </Panel>
      <Panel title="内存与操作系统">
        <KeyValueList items={memoryOsItems} />
      </Panel>
    </div>

    <Panel title="加速器" description="检测到的 GPU / NPU 加速设备。">
      {#if hardware.accelerators.length === 0}
        <p class="text-muted-foreground text-sm">未检测到或当前进程未暴露任何加速设备。</p>
      {:else}
        <div class="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {#each hardware.accelerators as accelerator (accelerator.index)}
            <article class="bg-muted/40 rounded-xl border p-3.5">
              <div class="mb-2.5 flex items-start justify-between gap-2">
                <div class="min-w-0">
                  <h3 class="truncate text-sm font-semibold">{acceleratorTitle(accelerator)}</h3>
                  <p class="text-muted-foreground mt-0.5 text-xs">
                    {shown(accelerator.vendor)} · {acceleratorKindLabel(accelerator.kind)}
                  </p>
                </div>
                <span class="bg-muted text-muted-foreground rounded-md px-2 py-0.5 font-mono text-xs">
                  #{accelerator.index}
                </span>
              </div>
              <dl class="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-xs">
                <dt class="text-muted-foreground">架构</dt>
                <dd class="font-medium">{shown(accelerator.architecture)}</dd>
                <dt class="text-muted-foreground">显存</dt>
                <dd class="font-medium tabular-nums">
                  {accelerator.memory.capacity_bytes ? formatCapacity(accelerator.memory.capacity_bytes) : "未检测到"} ({memoryKindLabel(accelerator.memory.kind)})
                </dd>
                <dt class="text-muted-foreground">驱动</dt>
                <dd>{driverLabel(accelerator)}</dd>
                <dt class="text-muted-foreground">功耗</dt>
                <dd class="tabular-nums">{powerLabel(accelerator)}</dd>
              </dl>
            </article>
          {/each}
        </div>
      {/if}
    </Panel>

    <Panel title="摘要" description="适合用于问题反馈或技术支持沟通的纯文本硬件摘要。">
      <CodeBlock code={hardwareSummary(hardware)} title="hardware.txt" maxHeight="24rem" wrap />
    </Panel>
  {/if}
</PageContainer>
