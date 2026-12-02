<script lang="ts">
  import { untrack } from "svelte";
  import type { ActivityInspectReport, ActivityLogEntry, ActivityStatsData, AlertsResponse } from "../lib/types";
  import {
    activityExportUrl,
    activityRevision,
    getActivity,
    getActivityInspect,
    getActivityStats,
    getAlerts,
    inflightRequestEntries,
  } from "../stores/api";
  import { connectionState } from "../stores/theme";
  import { persistentStore } from "../stores/persistent";
  import {
    emptyActivityFilters,
    hasActiveFilters,
    normalizeActivityFilters,
    type ActivityFilters,
  } from "../lib/activityFilters";
  import { formatDuration } from "../lib/format";
  import { httpStatusBadgeClass } from "../lib/localize";
  import ActivityStats from "../components/ActivityStats.svelte";
  import ActivityTable from "../components/ActivityTable.svelte";
  import * as Card from "$lib/components/ui/card/index.js";
  import { Button } from "$lib/components/ui/button/index.js";
  import { AlertTriangle, ChevronDown, ChevronUp, Download, Gauge, RotateCcw } from "@lucide/svelte";

  const storedPageSize = persistentStore<number>("activity-page-size", 25);
  const storedFilters = persistentStore<ActivityFilters>(
    "activity-filters",
    emptyActivityFilters()
  );

  let rows = $state<ActivityLogEntry[]>([]);
  let stats = $state<ActivityStatsData | null>(null);
  let inspect = $state<ActivityInspectReport | null>(null);
  let alertsState = $state<AlertsResponse | null>(null);
  // The per-model speed table is the most useful part of the inspect panel,
  // so it opens by default; the aggregate line above it stays as the summary.
  let inspectOpen = $state(true);
  let page = $state(1);
  let limit = $state($storedPageSize);
  let sort = $state("id");
  let order = $state<"asc" | "desc">("desc");
  let total = $state(0);
  let totalPages = $state(0);
  // svelte-ignore state_referenced_locally
  let filters = $state<ActivityFilters>(normalizeActivityFilters($storedFilters));
  let requestID = 0;
  let refreshTimer: ReturnType<typeof setTimeout> | null = null;
  let lastRefresh = 0;

  async function refreshActivity() {
    if (refreshTimer !== null) {
      clearTimeout(refreshTimer);
      refreshTimer = null;
    }
    lastRefresh = Date.now();
    const id = ++requestID;
    try {
      const [activity, activityStats, inspectReport, alerts] = await Promise.all([
        getActivity({ page, limit, sort, order, filters }),
        // Stats follow the table's filter: the cards, the inspect panel and
        // the table must describe the same rows, or the same page shows the
        // same label twice with two different numbers.
        getActivityStats(filters),
        getActivityInspect(filters),
        getAlerts().catch(() => null),
      ]);
      if (id !== requestID) return;
      rows = activity.data;
      total = activity.total;
      totalPages = activity.total_pages;
      stats = activityStats;
      inspect = inspectReport;
      alertsState = alerts;
    } catch (error) {
      console.error("Failed to refresh activity:", error);
    }
  }

  function setPage(nextPage: number) {
    page = nextPage;
  }

  function setPageSize(nextLimit: number) {
    limit = nextLimit;
    page = 1;
    storedPageSize.set(nextLimit);
  }

  function setSort(nextSort: string, nextOrder: "asc" | "desc") {
    sort = nextSort;
    order = nextOrder;
    page = 1;
  }

  function setFilters(nextFilters: ActivityFilters) {
    filters = nextFilters;
    page = 1;
    storedFilters.set(nextFilters);
  }

  function applyQuickFilter(patch: Partial<ActivityFilters>) {
    setFilters({ ...emptyActivityFilters(), ...patch });
  }

  // scheduleRefresh throttles SSE-driven refreshes to one per second; a
  // user-driven refreshActivity cancels any pending timer.
  function scheduleRefresh() {
    if (refreshTimer !== null) return;
    const wait = Math.max(0, 1000 - (Date.now() - lastRefresh));
    refreshTimer = setTimeout(() => {
      refreshTimer = null;
      refreshActivity();
    }, wait);
  }

  // Refresh immediately on connect and when the user changes paging/sorting.
  $effect(() => {
    if ($connectionState !== "connected") return;
    page;
    limit;
    sort;
    order;
    filters;
    untrack(() => {
      refreshActivity();
    });
  });

  // New activity only changes what page 1 shows; skip SSE-driven refreshes
  // while browsing older pages. seenRevision keeps the effect's initial run
  // (and re-runs from other deps) from scheduling a redundant fetch.
  let seenRevision = $activityRevision;
  $effect(() => {
    if ($connectionState !== "connected") return;
    const revision = $activityRevision;
    untrack(() => {
      if (revision === seenRevision) return;
      seenRevision = revision;
      if (page === 1) scheduleRefresh();
    });
  });

  $effect(() => {
    return () => {
      if (refreshTimer !== null) clearTimeout(refreshTimer);
    };
  });
</script>

<div class="mx-auto flex w-full max-w-[1600px] flex-col gap-4">
  <ActivityStats {stats} filtered={hasActiveFilters(filters)} />

  {#if alertsState && (alertsState.err_rate_5m > 0 || alertsState.active_count > 0)}
    {@const highErr = alertsState.err_rate_5m >= 5 || alertsState.active_count > 0}
    <div
      class={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-4 py-2.5 text-xs ${
        highErr
          ? "border-destructive/40 bg-destructive/8 text-destructive"
          : "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300"
      }`}
      role="status"
    >
      <div class="flex flex-wrap items-center gap-2">
        <AlertTriangle class="size-4 shrink-0" />
        <span class="font-semibold">最近 5 分钟错误率: {alertsState.err_rate_5m.toFixed(1)}%</span>
        {#if alertsState.active_count > 0}
          <span>· {alertsState.active_count} 个活跃告警</span>
        {/if}
      </div>
      {#if alertsState.err_rate_5m > 0}
        <Button
          variant="outline"
          size="sm"
          class="h-7 px-2.5 text-xs"
          onclick={() => applyQuickFilter({ status: "error" })}
        >
          仅查看失败请求
        </Button>
      {/if}
    </div>
  {/if}

  {#if inspect}
    <Card.Root class="gap-0 py-0">
      <Card.Header class="flex flex-row flex-wrap items-center justify-between gap-3 border-b border-border/70 px-4 py-3">
        <div class="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
          <span class="font-semibold">请求诊断分析</span>
          <span class="text-muted-foreground text-xs tabular-nums">
            已分析 <strong class="text-foreground">{inspect.total_requests}</strong> 条 ·
            错误
            <strong class={inspect.error_requests > 0 ? "text-destructive" : "text-foreground"}>
              {inspect.error_requests} ({inspect.error_rate_percent.toFixed(1)}%)
            </strong>
            · 慢请求 (&ge;{inspect.slow_duration_ms}ms 或 &le;{inspect.slow_tps} tok/s)
            <strong class={inspect.slow_requests > 0 ? "text-amber-600 dark:text-amber-400" : "text-foreground"}>
              {inspect.slow_requests}
            </strong>
          </span>
        </div>

        <div class="flex flex-wrap items-center gap-1.5">
          <Button
            variant={filters.status === "error" ? "default" : "outline"}
            size="sm"
            class="h-7 text-xs"
            onclick={() => applyQuickFilter({ status: filters.status === "error" ? "" : "error" })}
          >
            <AlertTriangle class="mr-1 size-3.5" />
            仅看错误 ({inspect.error_requests})
          </Button>
          <Button
            variant={filters.maxTPS === "5" ? "default" : "outline"}
            size="sm"
            class="h-7 text-xs"
            onclick={() => applyQuickFilter({ maxTPS: filters.maxTPS === "5" ? "" : "5" })}
          >
            <Gauge class="mr-1 size-3.5" />
            慢速 (&le;5 tok/s)
          </Button>
          {#if hasActiveFilters(filters)}
            <Button
              variant="ghost"
              size="sm"
              class="h-7 text-xs"
              onclick={() => setFilters(emptyActivityFilters())}
            >
              <RotateCcw class="mr-1 size-3" />
              重置筛选
            </Button>
          {/if}
          <a
            href={activityExportUrl("csv", filters)}
            class="border-border bg-background hover:bg-muted inline-flex h-7 items-center rounded-lg border px-2.5 text-xs font-medium transition-colors"
          >
            <Download class="mr-1 size-3.5" />
            导出 CSV
          </a>
          <Button
            variant="ghost"
            size="sm"
            class="text-muted-foreground h-7 text-xs"
            onclick={() => (inspectOpen = !inspectOpen)}
          >
            {inspectOpen ? "收起明细" : "展开明细"}
            {#if inspectOpen}
              <ChevronUp class="ml-1 size-3.5" />
            {:else}
              <ChevronDown class="ml-1 size-3.5" />
            {/if}
          </Button>
        </div>
      </Card.Header>

      {#if inspectOpen}
        <Card.Content class="grid gap-6 p-4 lg:grid-cols-2">
          <div class="min-w-0">
            <div class="text-muted-foreground mb-2.5 text-xs font-semibold">
              各模型速度与稳定性表现
            </div>
            {#if inspect.model_summaries.length === 0}
              <div class="bg-muted/25 text-muted-foreground rounded-lg border border-dashed py-6 text-center text-xs">
                当前筛选条件下暂无模型请求数据
              </div>
            {:else}
              <div class="overflow-x-auto rounded-lg border border-border/70">
                <table class="w-full text-xs">
                  <thead>
                    <tr class="bg-muted/40 text-muted-foreground border-b text-left">
                      <th class="px-3 py-2 font-medium">模型</th>
                      <th class="px-2.5 py-2 font-medium">请求数</th>
                      <th class="px-2.5 py-2 font-medium">错误率</th>
                      <th class="px-2.5 py-2 font-medium">平均首字延迟</th>
                      <th class="px-2.5 py-2 font-medium" title="按 Token 加权的生成速度；括号内为 P50">生成速度</th>
                      <th class="px-3 py-2 font-medium">P95 耗时</th>
                    </tr>
                  </thead>
                  <tbody class="divide-y divide-border/50">
                    {#each inspect.model_summaries as ms (ms.model)}
                      <tr class="hover:bg-muted/25 tabular-nums transition-colors">
                        <td class="px-3 py-2 font-medium">{ms.model}</td>
                        <td class="px-2.5 py-2">{ms.requests}</td>
                        <td class={["px-2.5 py-2", ms.error_count > 0 && "font-medium text-destructive"]}>
                          {ms.error_rate_percent.toFixed(1)}%
                        </td>
                        <td class="px-2.5 py-2">{ms.avg_ttft_ms > 0 ? formatDuration(Math.round(ms.avg_ttft_ms)) : "-"}</td>
                        <td class="px-2.5 py-2">
                          {#if ms.avg_tokens_per_second > 0}
                            <span class="font-medium">{ms.avg_tokens_per_second.toFixed(1)}</span>
                            <span class="text-muted-foreground"> tok/s (P50 {ms.p50_tokens_per_second.toFixed(1)})</span>
                          {:else}
                            -
                          {/if}
                        </td>
                        <td class="px-3 py-2">{ms.p95_duration_ms > 0 ? formatDuration(Math.round(ms.p95_duration_ms)) : "-"}</td>
                      </tr>
                    {/each}
                  </tbody>
                </table>
              </div>
            {/if}
          </div>

          <div class="min-w-0">
            <div class="text-muted-foreground mb-2.5 text-xs font-semibold">
              高频错误与 HTTP 状态码分布
            </div>
            {#if inspect.status_breakdown.length > 0}
              <div class="mb-3 flex flex-wrap gap-1.5 text-xs tabular-nums">
                {#each inspect.status_breakdown as sb (sb.status_code)}
                  <span class={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 font-medium ${httpStatusBadgeClass(sb.status_code)}`}>
                    HTTP {sb.status_code}
                    <span class="font-bold">{sb.count}</span>
                  </span>
                {/each}
              </div>
            {/if}
            {#if inspect.top_errors.length === 0}
              <div class="bg-muted/25 text-muted-foreground rounded-lg border border-dashed py-6 text-center text-xs">
                当前筛选条件下无错误记录
              </div>
            {:else}
              <ul class="space-y-1.5 text-xs">
                {#each inspect.top_errors.slice(0, 6) as errItem}
                  <li class="bg-destructive/6 border-destructive/15 flex items-start justify-between gap-2 rounded-lg border px-3 py-1.5">
                    <span class="truncate font-mono text-destructive" title={errItem.error_msg}>
                      [{errItem.model || "-"}] {errItem.error_msg}
                    </span>
                    <span class="bg-destructive/15 text-destructive shrink-0 rounded-full px-1.5 py-0.5 text-[11px] font-semibold tabular-nums">
                      {errItem.count}×
                    </span>
                  </li>
                {/each}
              </ul>
            {/if}
          </div>
        </Card.Content>
      {/if}
    </Card.Root>
  {/if}

  <ActivityTable
    metrics={rows}
    inflightRequests={$inflightRequestEntries}
    storagePrefix="activity"
    showModelColumn={true}
    showPagination={true}
    {page}
    {limit}
    {total}
    totalPages={totalPages}
    onPageChange={setPage}
    onPageSizeChange={setPageSize}
    {sort}
    {order}
    onSortChange={setSort}
    {filters}
    onFiltersChange={setFilters}
    title="请求明细日志"
    cardClass="min-h-[28rem] overflow-auto"
    emptyMessage="暂无请求活动记录"
  />
</div>
