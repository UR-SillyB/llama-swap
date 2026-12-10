<script lang="ts">
  import { untrack } from "svelte";
  import { get } from "svelte/store";
  import { link } from "svelte-spa-router";
  import type {
    ActivityInspectReport,
    ActivityLogEntry,
    ActivityPage,
    ActivityStatsData,
    AlertsResponse,
  } from "../lib/types";
  import {
    activityExportUrl,
    activityRevision,
    inflightRequestEntries,
    opsEventRevision,
  } from "../stores/api";
  import { connectionState, screenWidth } from "../stores/theme";
  import { persistentStore } from "../stores/persistent";
  import { toast } from "../stores/toast";
  import {
    activeFilterCount,
    emptyActivityFilters,
    filtersFromQuery,
    hasActiveFilters,
    normalizeActivityFilters,
    queryPatchFromFilters,
    appendActivityFilters,
    type ActivityFilters,
  } from "../lib/activityFilters";
  import { apiUrl } from "../lib/apiPath";
  import { readQuery, setQuery } from "../lib/urlState";
  import { createResource } from "../lib/resource";
  import { onRevision } from "../lib/sseRefresh";
  import { pageVisible } from "../stores/visibility";
  import { formatDuration } from "../lib/format";
  import { httpStatusTone, type Tone } from "../lib/status";
  import ActivityStats from "../components/ActivityStats.svelte";
  import ActivityTable from "../components/ActivityTable.svelte";
  import TokenHistogram from "../components/TokenHistogram.svelte";
  import FilterDrawer from "../components/activity-table/FilterDrawer.svelte";
  import {
    EmptyState,
    ErrorState,
    InlineAlert,
    PageContainer,
    PageHeader,
    Panel,
    SkeletonRows,
    StateDot,
    StatusBadge,
    Toolbar,
  } from "../components/kit/index.js";
  import { Button } from "$lib/components/ui/button/index.js";
  import * as DropdownMenu from "$lib/components/ui/dropdown-menu/index.js";
  import * as Sheet from "$lib/components/ui/sheet/index.js";
  import { Activity, AlertTriangle, ChevronDown, Download, Gauge, ListFilter, Loader2, RotateCcw, X } from "@lucide/svelte";

  const PAGE_SIZES = [10, 25, 50, 100];
  const storedPageSize = persistentStore<number>("activity-page-size", 25);
  const storedFilters = persistentStore<ActivityFilters>("activity-filters", emptyActivityFilters());
  const storedFilterOpen = persistentStore<boolean>("activity-filter-open", false);

  async function requestJSON<T>(path: string, query: URLSearchParams, signal: AbortSignal): Promise<T> {
    const suffix = query.size > 0 ? `?${query}` : "";
    const response = await fetch(apiUrl(`${path}${suffix}`), { signal });
    if (!response.ok) throw new Error(`请求失败：HTTP ${response.status}`);
    return await response.json() as T;
  }

  function metricsQuery(filters: ActivityFilters, extra: Record<string, string> = {}): URLSearchParams {
    const query = new URLSearchParams(extra);
    appendActivityFilters(query, filters);
    return query;
  }

  // Alerts have their own cadence: on mount, every 30s while visible, and a
  // throttled operations-event refresh. createResource owns the single
  // visibility catch-up and aborts the underlying request on unmount.
  const alertsResource = createResource<AlertsResponse>(
    "activity-home-alerts",
    (signal) => requestJSON<AlertsResponse>("/api/alerts", new URLSearchParams(), signal),
    { pollMs: 30_000, pauseWhenHidden: true }
  );

  const initialStoredSize = $storedPageSize;
  const initialLimit = PAGE_SIZES.includes(initialStoredSize) ? initialStoredSize : 25;
  if (initialLimit !== initialStoredSize) storedPageSize.set(initialLimit);

  // URL state wins over localStorage on entry (5.2). Absent parameters leave
  // the stored value alone; present-but-empty parameters explicitly clear it.
  const initialFilters = filtersFromQuery(readQuery(), normalizeActivityFilters($storedFilters));

  let rows = $state<ActivityLogEntry[]>([]);
  let stats = $state<ActivityStatsData | undefined>(undefined);
  let inspect = $state<ActivityInspectReport | undefined>(undefined);
  let activityError = $state<Error | undefined>(undefined);
  let inspectError = $state<Error | undefined>(undefined);
  let activityLoading = $state(true);
  let activityRefreshing = $state(false);
  let inspectLoading = $state(true);
  let inspectRefreshing = $state(false);

  let page = $state(1);
  let limit = $state(initialLimit);
  let sort = $state("id");
  let order = $state<"asc" | "desc">("desc");
  let total = $state(0);
  let totalPages = $state(0);
  let filters = $state<ActivityFilters>(initialFilters);
  let filterOpen = $state($storedFilterOpen);
  let filterSheetOpen = $state(false);
  let histogramOpen = $state(true);
  let inspectOpen = $state(true);
  let pageRevision = $state(get(activityRevision));
  let activityTable = $state<{ openExportDialog: (tab?: "markdown" | "screenshot") => void } | null>(null);

  let newCount = $derived(page > 1 ? Math.max(0, $activityRevision - pageRevision) : 0);
  let filterCount = $derived(activeFilterCount(filters));
  let disconnected = $derived($connectionState !== "connected");
  let alertData = $derived($alertsResource.data);
  let alertVisible = $derived(!!alertData && (alertData.err_rate_5m > 0 || alertData.active_count > 0));
  let alertTone = $derived<Tone>(
    alertData && (alertData.err_rate_5m >= 5 || alertData.active_count > 0) ? "destructive" : "warning"
  );

  // Migrate the old histogram preference to Panel's positive `open` key while
  // retaining the original activity-* key for backwards compatibility.
  try {
    if (localStorage.getItem("activity-histogram-open") === null) {
      const old = localStorage.getItem("activity-histogram-collapsed");
      if (old !== null) localStorage.setItem("activity-histogram-open", JSON.stringify(!JSON.parse(old)));
    }
  } catch {
    // Storage can be unavailable; Panel falls back to its default open state.
  }

  $effect(() => storedFilterOpen.set(filterOpen));
  $effect(() => {
    try {
      localStorage.setItem("activity-histogram-collapsed", JSON.stringify(!histogramOpen));
    } catch {
      // The Panel still keeps its own activity-histogram-open key.
    }
  });

  interface FilterChip {
    key: keyof ActivityFilters;
    label: string;
    value: string;
  }

  const filterLabels: Record<keyof ActivityFilters, string> = {
    model: "模型",
    src: "来源",
    status: "状态",
    task: "任务",
    search: "搜索",
    minID: "起始 ID",
    maxID: "结束 ID",
    minDurationMs: "最小耗时",
    maxTPS: "最大速度",
    hasCapture: "抓包",
  };

  function filterValueLabel(key: keyof ActivityFilters, value: string): string {
    if (key === "status" && value === "error") return "失败";
    if (key === "hasCapture") return value === "true" ? "有抓包" : "无抓包";
    if (key === "minDurationMs") return `${value} ms`;
    if (key === "maxTPS") return `≤ ${value} tok/s`;
    return value;
  }

  let filterChips = $derived.by(() => {
    const chips: FilterChip[] = [];
    for (const key of Object.keys(filterLabels) as (keyof ActivityFilters)[]) {
      const value = filters[key].trim();
      if (value) chips.push({ key, label: filterLabels[key], value: filterValueLabel(key, value) });
    }
    return chips;
  });

  let activityRequestID = 0;
  let inspectRequestID = 0;
  let activityController: AbortController | null = null;
  let inspectController: AbortController | null = null;
  let activityDirty = true;
  let inspectDirty = true;
  let activityQueued = false;
  let inspectQueued = false;

  function scheduleActivityRefresh(): void {
    activityDirty = true;
    if (!get(pageVisible) || get(connectionState) !== "connected") return;
    if (activityQueued) return;
    activityQueued = true;
    queueMicrotask(() => {
      activityQueued = false;
      if (activityDirty) void refreshActivity();
    });
  }

  function scheduleInspectRefresh(): void {
    inspectDirty = true;
    if (!get(pageVisible) || get(connectionState) !== "connected") return;
    if (inspectQueued) return;
    inspectQueued = true;
    queueMicrotask(() => {
      inspectQueued = false;
      if (inspectDirty) void refreshInspect();
    });
  }

  async function refreshActivity(userInitiated = false): Promise<void> {
    if (!get(pageVisible) || get(connectionState) !== "connected") {
      activityDirty = true;
      return;
    }
    activityDirty = false;
    activityController?.abort();
    const controller = new AbortController();
    activityController = controller;
    const id = ++activityRequestID;
    const requestPage = page;
    const requestLimit = limit;
    const requestSort = sort;
    const requestOrder = order;
    const requestFilters = { ...filters };
    activityLoading = rows.length === 0 && !stats;
    activityRefreshing = !activityLoading;

    try {
      const [activity, activityStats] = await Promise.all([
        requestJSON<ActivityPage>(
          "/api/metrics/activity",
          metricsQuery(requestFilters, {
            page: String(requestPage),
            limit: String(requestLimit),
            sort: requestSort,
            order: requestOrder,
          }),
          controller.signal
        ),
        requestJSON<ActivityStatsData>("/api/metrics/stats", metricsQuery(requestFilters), controller.signal),
      ]);
      if (id !== activityRequestID) return;
      rows = activity.data;
      total = activity.total;
      totalPages = activity.total_pages;
      stats = activityStats;
      activityError = undefined;
      pageRevision = get(activityRevision);
    } catch (error) {
      if (id !== activityRequestID || controller.signal.aborted) return;
      const failure = error instanceof Error ? error : new Error(String(error));
      activityError = failure;
      if (userInitiated) toast.error(`刷新请求活动失败：${failure.message}`);
    } finally {
      if (id === activityRequestID) {
        activityLoading = false;
        activityRefreshing = false;
        activityController = null;
      }
    }
  }

  async function refreshInspect(userInitiated = false): Promise<void> {
    if (!get(pageVisible) || get(connectionState) !== "connected") {
      inspectDirty = true;
      return;
    }
    inspectDirty = false;
    inspectController?.abort();
    const controller = new AbortController();
    inspectController = controller;
    const id = ++inspectRequestID;
    const requestFilters = { ...filters };
    inspectLoading = !inspect;
    inspectRefreshing = !!inspect;
    try {
      const report = await requestJSON<ActivityInspectReport>(
        "/api/metrics/inspect",
        metricsQuery(requestFilters),
        controller.signal
      );
      if (id !== inspectRequestID) return;
      inspect = report;
      inspectError = undefined;
    } catch (error) {
      if (id !== inspectRequestID || controller.signal.aborted) return;
      const failure = error instanceof Error ? error : new Error(String(error));
      inspectError = failure;
      if (userInitiated) toast.error(`刷新诊断失败：${failure.message}`);
    } finally {
      if (id === inspectRequestID) {
        inspectLoading = false;
        inspectRefreshing = false;
        inspectController = null;
      }
    }
  }

  function setPage(nextPage: number): void {
    pageRevision = get(activityRevision);
    page = nextPage;
  }

  function setPageSize(nextLimit: number): void {
    limit = nextLimit;
    page = 1;
    pageRevision = get(activityRevision);
    storedPageSize.set(nextLimit);
  }

  function setSort(nextSort: string, nextOrder: "asc" | "desc"): void {
    sort = nextSort;
    order = nextOrder;
    page = 1;
    pageRevision = get(activityRevision);
  }

  function setFilters(nextFilters: ActivityFilters): void {
    filters = normalizeActivityFilters(nextFilters);
    page = 1;
    pageRevision = get(activityRevision);
    storedFilters.set(filters);
    setQuery(queryPatchFromFilters(filters), { replace: true });
  }

  function applyQuickFilter(patch: Partial<ActivityFilters>): void {
    setFilters({ ...emptyActivityFilters(), ...patch });
  }

  function toggleErrorFilter(): void {
    setFilters({ ...filters, status: filters.status === "error" ? "" : "error" });
  }

  function openFilters(): void {
    if ($screenWidth === "xs") filterSheetOpen = true;
    else filterOpen = !filterOpen;
  }

  function downloadExport(format: "csv" | "json"): void {
    const anchor = document.createElement("a");
    anchor.href = activityExportUrl(format, filters);
    anchor.download = `llama-swap-activity.${format}`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
  }

  function retryActivity(): void {
    void refreshActivity(true);
  }

  function retryInspect(): void {
    void refreshInspect(true);
  }

  // Activity and stats share a 2s SSE throttle. Page 2+ remains frozen, but
  // the revision delta drives the "有 N 条新请求" action in the table header.
  $effect(() => {
    const stopActivity = onRevision(activityRevision, () => {
      if (page === 1) scheduleActivityRefresh();
    }, { throttleMs: 2_000 });
    const stopInspect = onRevision(activityRevision, () => {
      if (inspectOpen) scheduleInspectRefresh();
    }, { throttleMs: 15_000 });
    const stopAlerts = onRevision(opsEventRevision, () => {
      void alertsResource.refresh(true);
    }, { throttleMs: 5_000 });
    const stopVisible = pageVisible.subscribe((visible) => {
      if (!visible) return;
      // One coalesced catch-up round; concurrent SSE catch-ups join the same
      // microtasks and createResource deduplicates the alerts request.
      scheduleActivityRefresh();
      if (inspectOpen) scheduleInspectRefresh();
      void alertsResource.refresh(true);
    });
    return () => {
      stopActivity();
      stopInspect();
      stopAlerts();
      stopVisible();
      activityController?.abort();
      inspectController?.abort();
    };
  });

  // Explicit request dependencies only; response state is written in untracked
  // async functions so refreshing cannot retrigger its own effect.
  $effect(() => {
    const connected = $connectionState === "connected";
    page;
    limit;
    sort;
    order;
    filters;
    untrack(() => {
      if (connected) scheduleActivityRefresh();
    });
  });

  // Inspect always loads on mount and filter changes, even while collapsed, so
  // its summary remains accurate. Expanding it requests a fresh report.
  $effect(() => {
    const connected = $connectionState === "connected";
    filters;
    untrack(() => {
      if (connected) scheduleInspectRefresh();
    });
  });
  $effect(() => {
    const connected = $connectionState === "connected";
    const open = inspectOpen;
    untrack(() => {
      if (connected && open) scheduleInspectRefresh();
    });
  });
</script>

<PageContainer layout="dashboard">
  <PageHeader title="请求与诊断" description="所有经过 llama-swap 的推理请求、速度分布与诊断。" icon={Activity}>
    {#snippet meta()}
      <StateDot tone={$inflightRequestEntries.length > 0 ? "brand" : "neutral"} label="进行中请求" />
      <span class="tabular-nums">{$inflightRequestEntries.length} 个进行中</span>
      {#if activityRefreshing}
        <Loader2 class="size-3.5 animate-spin" aria-label="正在刷新" />
      {/if}
      {#if disconnected}
        <StatusBadge tone="neutral" size="sm">数据可能已过期</StatusBadge>
      {/if}
      {#each filterChips as chip (chip.key)}
        <StatusBadge tone="neutral" size="sm" class="max-w-full gap-1">
          <span class="max-w-48 truncate">{chip.label}={chip.value}</span>
          <button
            type="button"
            class="inline-flex size-4 items-center justify-center rounded-sm hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
            aria-label="移除{chip.label}筛选"
            onclick={() => setFilters({ ...filters, [chip.key]: "" })}
          >
            <X class="size-3" aria-hidden="true" />
          </button>
        </StatusBadge>
      {/each}
    {/snippet}
    {#snippet actions()}
      <Button variant="outline" size="sm" onclick={openFilters} aria-expanded={$screenWidth === "xs" ? filterSheetOpen : filterOpen}>
        <ListFilter class="size-4" />
        筛选{filterCount > 0 ? ` (${filterCount})` : ""}
      </Button>
      <DropdownMenu.Root>
        <DropdownMenu.Trigger>
          {#snippet child({ props })}
            <Button {...props} variant="outline" size="sm" aria-label="导出请求活动">
              <Download class="size-4" />
              导出
              <ChevronDown class="size-3.5" />
            </Button>
          {/snippet}
        </DropdownMenu.Trigger>
        <DropdownMenu.Content align="end">
          <DropdownMenu.Item onSelect={() => downloadExport("csv")}>CSV</DropdownMenu.Item>
          <DropdownMenu.Item onSelect={() => downloadExport("json")}>JSON</DropdownMenu.Item>
          <DropdownMenu.Item disabled={rows.length === 0} onSelect={() => activityTable?.openExportDialog("screenshot")}>
            表格截图
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Root>
    {/snippet}
  </PageHeader>

  {#if alertVisible && alertData}
    <InlineAlert
      tone={alertTone}
      title="近 5 分钟错误率 {alertData.err_rate_5m.toFixed(1)}% · {alertData.active_count} 个活跃告警"
    >
      {#snippet action()}
        {#if alertData.err_rate_5m > 0}
          <Button variant="outline" size="sm" class="h-7 text-xs" onclick={toggleErrorFilter}>
            仅查看失败请求
          </Button>
        {/if}
      {/snippet}
    </InlineAlert>
  {/if}

  {#if activityError && (stats || rows.length > 0)}
    <InlineAlert tone="destructive" title="刷新请求活动失败" description={activityError.message}>
      {#snippet action()}
        <Button variant="outline" size="sm" class="h-7 text-xs" onclick={retryActivity}>重试</Button>
      {/snippet}
    </InlineAlert>
  {/if}

  <ActivityStats
    {stats}
    loading={activityLoading}
    error={activityError}
    onretry={retryActivity}
    errorFilterActive={filters.status === "error"}
    onclick={toggleErrorFilter}
  />

  <div class="grid grid-cols-1 gap-4 xl:grid-cols-2">
    <Panel
      title="速度分布"
      description="当前筛选请求的提示词处理与 Token 生成速度"
      collapsible
      bind:open={histogramOpen}
      storageKey="activity-histogram-open"
    >
      {#snippet actions()}
        {#if activityRefreshing}<Loader2 class="text-muted-foreground size-3.5 animate-spin" aria-label="正在刷新速度分布" />{/if}
        {#if disconnected}<StatusBadge tone="neutral" size="sm">数据可能已过期</StatusBadge>{/if}
      {/snippet}
      {#if histogramOpen}
        {#if !stats && activityLoading}
          <SkeletonRows rows={4} />
        {:else if !stats && activityError}
          <ErrorState message="加载速度分布失败：{activityError.message}" onretry={retryActivity} />
        {:else}
          <div class="grid gap-6 md:grid-cols-2 xl:grid-cols-1 2xl:grid-cols-2">
            <section class="min-w-0">
              <h3 class="mb-2 text-xs font-medium">提示词预填充速度分布</h3>
              {#if stats?.prompt_histogram}
                <TokenHistogram data={stats.prompt_histogram} unit="tok/s" />
              {:else}
                <EmptyState title="暂无提示词处理速度数据" description="产生流式请求后会显示分布。" />
              {/if}
            </section>
            <section class="min-w-0">
              <h3 class="mb-2 text-xs font-medium">Token 生成速度分布</h3>
              {#if stats?.gen_histogram}
                <TokenHistogram data={stats.gen_histogram} unit="tok/s" />
              {:else}
                <EmptyState title="暂无生成速度数据" description="产生流式请求后会显示分布。" />
              {/if}
            </section>
          </div>
        {/if}
      {/if}
    </Panel>

    <Panel
      title="诊断"
      description={inspect ? `已分析 ${inspect.total_requests} 条 · 错误 ${inspect.error_requests} (${inspect.error_rate_percent.toFixed(1)}%) · 慢请求 ${inspect.slow_requests}` : "按当前筛选分析模型速度、状态码和错误"}
      collapsible
      bind:open={inspectOpen}
      storageKey="activity-inspect-open"
    >
      {#snippet actions()}
        {#if inspectRefreshing}<Loader2 class="text-muted-foreground size-3.5 animate-spin" aria-label="正在刷新诊断" />{/if}
        {#if disconnected}<StatusBadge tone="neutral" size="sm">数据可能已过期</StatusBadge>{/if}
      {/snippet}
      {#if inspectOpen}
        {#if !inspect && inspectLoading}
          <SkeletonRows rows={6} />
        {:else if !inspect && inspectError}
          <ErrorState message="加载诊断失败：{inspectError.message}" onretry={retryInspect} />
        {:else if inspect}
          {@const report = inspect}
          <div class="flex flex-col gap-4">
            {#if inspectError}
              <InlineAlert tone="destructive" title="刷新诊断失败" description={inspectError.message}>
                {#snippet action()}<Button variant="outline" size="sm" class="h-7 text-xs" onclick={retryInspect}>重试</Button>{/snippet}
              </InlineAlert>
            {/if}
            <Toolbar>
              {#snippet start()}
                <Button variant={filters.status === "error" ? "default" : "outline"} size="sm" class="h-8 text-xs" onclick={toggleErrorFilter}>
                  <AlertTriangle class="size-3.5" />
                  仅看错误 ({report.error_requests})
                </Button>
                <Button
                  variant={filters.maxTPS === "5" ? "default" : "outline"}
                  size="sm"
                  class="h-8 text-xs"
                  onclick={() => applyQuickFilter({ maxTPS: filters.maxTPS === "5" ? "" : "5" })}
                >
                  <Gauge class="size-3.5" />
                  慢速 (≤5 tok/s)
                </Button>
                {#if hasActiveFilters(filters)}
                  <Button variant="ghost" size="sm" class="h-8 text-xs" onclick={() => setFilters(emptyActivityFilters())}>
                    <RotateCcw class="size-3.5" />
                    重置筛选
                  </Button>
                {/if}
              {/snippet}
            </Toolbar>

            <section class="min-w-0">
              <h3 class="mb-2 text-xs font-medium">各模型速度与稳定性表现</h3>
              {#if inspect.model_summaries.length === 0}
                <EmptyState title="暂无模型请求数据" description="调整筛选条件或发送请求后再查看。" />
              {:else}
                <div class="overflow-x-auto rounded-lg border">
                  <table class="w-full text-xs">
                    <thead>
                      <tr class="bg-muted/60 text-muted-foreground border-b text-left">
                        <th class="px-2 py-2 font-medium whitespace-nowrap">模型</th>
                        <th class="px-2 py-2 font-medium whitespace-nowrap">请求数</th>
                        <th class="px-2 py-2 font-medium whitespace-nowrap">错误率</th>
                        <th class="px-2 py-2 font-medium whitespace-nowrap">平均首字延迟</th>
                        <th class="px-2 py-2 font-medium whitespace-nowrap" title="按 Token 加权的生成速度；括号内为 P50">生成速度</th>
                        <th class="px-2 py-2 font-medium whitespace-nowrap">P95 耗时</th>
                      </tr>
                    </thead>
                    <tbody class="divide-y">
                      {#each inspect.model_summaries as summary (summary.model)}
                        <!-- Numbers never wrap in this narrow panel; only a long model id may. -->
                        <tr class="tabular-nums hover:bg-accent/60">
                          <td class="max-w-[9rem] break-all px-2 py-2 font-medium">
                            <a
                              href={`/models/${encodeURIComponent(summary.model)}`}
                              use:link
                              class="text-link rounded-sm hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
                            >{summary.model}</a>
                          </td>
                          <td class="px-2 py-2 whitespace-nowrap">{summary.requests}</td>
                          <td class="px-2 py-2 whitespace-nowrap {summary.error_count > 0 ? "font-medium text-destructive-fg" : ""}">
                            {summary.error_rate_percent.toFixed(1)}%
                          </td>
                          <td class="px-2 py-2 whitespace-nowrap">{summary.avg_ttft_ms > 0 ? formatDuration(Math.round(summary.avg_ttft_ms)) : "-"}</td>
                          <td class="px-2 py-2 whitespace-nowrap">
                            {#if summary.avg_tokens_per_second > 0}
                              {summary.avg_tokens_per_second.toFixed(1)} tok/s
                              <span class="text-muted-foreground block">(P50 {summary.p50_tokens_per_second.toFixed(1)})</span>
                            {:else}-{/if}
                          </td>
                          <td class="px-2 py-2 whitespace-nowrap">{summary.p95_duration_ms > 0 ? formatDuration(Math.round(summary.p95_duration_ms)) : "-"}</td>
                        </tr>
                      {/each}
                    </tbody>
                  </table>
                </div>
              {/if}
            </section>

            <section class="min-w-0">
              <h3 class="mb-2 text-xs font-medium">HTTP 状态码分布</h3>
              {#if inspect.status_breakdown.length === 0}
                <p class="text-muted-foreground text-xs">当前筛选条件下没有状态码记录。</p>
              {:else}
                <div class="flex flex-wrap gap-1.5">
                  {#each inspect.status_breakdown as item (item.status_code)}
                    <StatusBadge tone={httpStatusTone(item.status_code)} size="sm" class="font-mono tabular-nums">
                      HTTP {item.status_code} · {item.count}
                    </StatusBadge>
                  {/each}
                </div>
              {/if}
            </section>

            <section class="min-w-0">
              <h3 class="mb-2 text-xs font-medium">错误 Top 6</h3>
              {#if inspect.top_errors.length === 0}
                <EmptyState title="当前筛选条件下无错误记录" />
              {:else}
                <ul class="flex flex-col gap-2 text-xs">
                  {#each inspect.top_errors.slice(0, 6) as item, index (`${item.model}-${item.error_msg}-${index}`)}
                    <li class="bg-destructive/10 border-destructive/20 flex items-start justify-between gap-2 rounded-lg border px-3 py-2">
                      <div class="min-w-0">
                        {#if item.model}
                          <a
                            href={`/models/${encodeURIComponent(item.model)}`}
                            use:link
                            class="text-link mr-1 rounded-sm font-medium hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
                          >{item.model}</a>
                        {/if}
                        <span class="font-mono break-all text-destructive-fg" title={item.error_msg}>{item.error_msg}</span>
                      </div>
                      <StatusBadge tone="destructive" size="sm" class="shrink-0 tabular-nums">{item.count}×</StatusBadge>
                    </li>
                  {/each}
                </ul>
              {/if}
            </section>
          </div>
        {/if}
      {/if}
    </Panel>
  </div>

  <ActivityTable
    bind:this={activityTable}
    metrics={rows}
    inflightRequests={$inflightRequestEntries}
    storagePrefix="activity"
    showModelColumn={true}
    showPagination={true}
    {page}
    {limit}
    {total}
    {totalPages}
    onPageChange={setPage}
    onPageSizeChange={setPageSize}
    {sort}
    {order}
    onSortChange={setSort}
    {filters}
    onFiltersChange={setFilters}
    bind:filterOpen
    filtersInline={$screenWidth !== "xs"}
    showFilterToggle={false}
    showExport={false}
    refreshing={activityRefreshing}
    {newCount}
    staleData={disconnected}
    loading={activityLoading}
    error={activityError?.message}
    onretry={retryActivity}
    onCaptureFilterModel={(model) => applyQuickFilter({ model })}
    title="请求明细"
    emptyMessage={hasActiveFilters(filters) ? "当前筛选条件下暂无请求活动记录" : "暂无请求活动记录"}
  />

  <Sheet.Root bind:open={filterSheetOpen}>
    <Sheet.Content side="right" class="overflow-y-auto">
      <Sheet.Header>
        <Sheet.Title>筛选请求</Sheet.Title>
        <Sheet.Description>筛选条件会同步到当前地址，并保留到下次访问。</Sheet.Description>
      </Sheet.Header>
      <div class="px-4 pb-6">
        <FilterDrawer
          bare
          {filters}
          onchange={setFilters}
          showRows={false}
        />
      </div>
    </Sheet.Content>
  </Sheet.Root>
</PageContainer>
