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
  import ActivityStats from "../components/ActivityStats.svelte";
  import ActivityTable from "../components/ActivityTable.svelte";
  import * as Card from "$lib/components/ui/card/index.js";
  import { Button } from "$lib/components/ui/button/index.js";
  import { AlertTriangle, ChevronDown, ChevronUp, Download, Gauge } from "@lucide/svelte";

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

<div class="p-2">
  <div class="mt-4 mb-4">
    <ActivityStats {stats} filtered={hasActiveFilters(filters)} />
  </div>

  {#if alertsState && (alertsState.err_rate_5m > 0 || alertsState.active_count > 0)}
    {@const highErr = alertsState.err_rate_5m >= 5 || alertsState.active_count > 0}
    <div
      class={`mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs ${
        highErr
          ? "border-destructive/50 bg-destructive/10 text-destructive"
          : "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300"
      }`}
      role="status"
    >
      <div class="flex flex-wrap items-center gap-2">
        <AlertTriangle class="size-4 shrink-0" />
        <span class="font-semibold">5 分钟错误率: {alertsState.err_rate_5m.toFixed(1)}%</span>
        {#if alertsState.active_count > 0}
          <span>· {alertsState.active_count} 个活跃告警</span>
        {/if}
      </div>
      {#if alertsState.err_rate_5m > 0}
        <Button
          variant="ghost"
          size="sm"
          class="h-6 px-2 text-xs"
          onclick={() => applyQuickFilter({ status: "error" })}
        >
          仅看失败
        </Button>
      {/if}
    </div>
  {/if}

  {#if inspect}
    <Card.Root class="mb-4 p-3">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="flex flex-wrap items-center gap-3 text-sm">
          <span class="font-medium">请求诊断分析</span>
          <span class="text-muted-foreground text-xs tabular-nums">
            已分析: {inspect.total_requests} · 错误:
            <span class={inspect.error_requests > 0 ? "font-semibold text-destructive" : "text-foreground"}>
              {inspect.error_requests} ({inspect.error_rate_percent.toFixed(1)}%)
            </span>
            · 慢请求 (&ge;{inspect.slow_duration_ms}ms 或 &le;{inspect.slow_tps} tok/s):
            <span class={inspect.slow_requests > 0 ? "font-semibold text-amber-500" : "text-foreground"}>
              {inspect.slow_requests}
            </span>
          </span>
        </div>

        <div class="flex flex-wrap items-center gap-2">
          <Button
            variant={filters.status === "error" ? "default" : "outline"}
            size="sm"
            class="h-7 text-xs"
            onclick={() => applyQuickFilter({ status: filters.status === "error" ? "" : "error" })}
          >
            <AlertTriangle class="mr-1 size-3.5" />
            错误 ({inspect.error_requests})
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
              重置
            </Button>
          {/if}
          <a
            href={activityExportUrl("csv", filters)}
            class="border-input bg-background hover:bg-accent inline-flex h-7 items-center rounded-md border px-2.5 text-xs font-medium"
          >
            <Download class="mr-1 size-3.5" />
            导出 CSV
          </a>
          <Button
            variant="ghost"
            size="sm"
            class="h-7 text-xs"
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
      </div>

      {#if inspectOpen}
        <div class="mt-3 grid gap-4 border-t pt-3 lg:grid-cols-2">
          <div>
            <div class="text-muted-foreground mb-2 text-xs font-semibold uppercase tracking-wider">
              各模型速度与稳定性
            </div>
            {#if inspect.model_summaries.length === 0}
              <p class="text-muted-foreground text-xs">当前筛选条件下无请求。</p>
            {:else}
              <div class="overflow-x-auto">
                <table class="w-full text-xs">
                  <thead>
                    <tr class="text-muted-foreground border-b text-left">
                      <th class="py-1 pr-2">模型</th>
                      <th class="py-1 pr-2">请求数</th>
                      <th class="py-1 pr-2">错误率</th>
                      <th class="py-1 pr-2">平均 TTFT</th>
                      <th class="py-1 pr-2" title="按 token 加权的生成速度；括号内为 P50">生成速度</th>
                      <th class="py-1">P95 耗时</th>
                    </tr>
                  </thead>
                  <tbody>
                    {#each inspect.model_summaries as ms (ms.model)}
                      <tr class="border-b border-border/50 tabular-nums">
                        <td class="py-1 pr-2 font-medium">{ms.model}</td>
                        <td class="py-1 pr-2">{ms.requests}</td>
                        <td class={["py-1 pr-2", ms.error_count > 0 && "text-destructive"]}>
                          {ms.error_rate_percent.toFixed(1)}%
                        </td>
                        <td class="py-1 pr-2">{ms.avg_ttft_ms > 0 ? formatDuration(Math.round(ms.avg_ttft_ms)) : "-"}</td>
                        <td class="py-1 pr-2">
                          {#if ms.avg_tokens_per_second > 0}
                            {ms.avg_tokens_per_second.toFixed(1)} t/s
                            <span class="text-muted-foreground">(P50 {ms.p50_tokens_per_second.toFixed(1)})</span>
                          {:else}
                            -
                          {/if}
                        </td>
                        <td class="py-1">{ms.p95_duration_ms > 0 ? formatDuration(Math.round(ms.p95_duration_ms)) : "-"}</td>
                      </tr>
                    {/each}
                  </tbody>
                </table>
              </div>
            {/if}
          </div>

          <div>
            <div class="text-muted-foreground mb-2 text-xs font-semibold uppercase tracking-wider">
              高频错误与状态码分布
            </div>
            {#if inspect.status_breakdown.length > 0}
              <div class="mb-2 flex flex-wrap gap-2 text-xs tabular-nums">
                {#each inspect.status_breakdown as sb (sb.status_code)}
                  <span class="rounded border px-2 py-0.5">
                    HTTP {sb.status_code}: <strong>{sb.count}</strong>
                  </span>
                {/each}
              </div>
            {/if}
            {#if inspect.top_errors.length === 0}
              <p class="text-muted-foreground text-xs">当前筛选条件下无错误记录。</p>
            {:else}
              <ul class="space-y-1 text-xs">
                {#each inspect.top_errors.slice(0, 6) as errItem}
                  <li class="flex items-start justify-between gap-2 rounded bg-muted/40 px-2 py-1">
                    <span class="truncate font-mono" title={errItem.error_msg}>
                      [{errItem.model || "-"}] {errItem.error_msg}
                    </span>
                    <span class="shrink-0 font-semibold tabular-nums">{errItem.count}×</span>
                  </li>
                {/each}
              </ul>
            {/if}
          </div>
        </div>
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
    cardClass="min-h-[30rem] overflow-auto"
    emptyMessage="暂无请求活动记录"
  />
</div>
