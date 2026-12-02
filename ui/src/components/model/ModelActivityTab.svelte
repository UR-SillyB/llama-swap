<script lang="ts">
  import { get, writable } from "svelte/store";
  import { ArrowRight, Loader2 } from "@lucide/svelte";
  import type { ActivityLogEntry } from "../../lib/types";
  import { activityRevision, inflightRequestEntries } from "../../stores/api";
  import { connectionState } from "../../stores/theme";
  import { persistentStore } from "../../stores/persistent";
  import { apiUrl } from "../../lib/apiPath";
  import {
    appendActivityFilters,
    emptyActivityFilters,
    normalizeActivityFilters,
    type ActivityFilters,
  } from "../../lib/activityFilters";
  import { onRevision } from "../../lib/sseRefresh";
  import { pageVisible } from "../../stores/visibility";
  import ActivityTable from "../ActivityTable.svelte";
  import { ErrorState, InlineAlert, SkeletonRows, StatusBadge } from "../kit/index.js";
  import { Button } from "$lib/components/ui/button/index.js";

  interface Props {
    modelId: string;
  }

  let { modelId }: Props = $props();

  const storedPageSize = persistentStore<number>("model-detail-activity-page-size", 25);
  const storedFilters = persistentStore<ActivityFilters>(
    "model-detail-activity-filters",
    emptyActivityFilters(),
  );

  let page = $state(1);
  let limit = $state(get(storedPageSize));
  let sort = $state("id");
  let order = $state<"asc" | "desc">("desc");
  // svelte-ignore state_referenced_locally
  let filters = $state<ActivityFilters>(normalizeActivityFilters(get(storedFilters)));

  // Local resource state avoids creating a new module-cache key for every SSE
  // refresh. One controller aborts superseded requests and the last one is
  // aborted on unmount.
  const activity = writable<{
    data?: { data: ActivityLogEntry[]; total: number; total_pages: number };
    error?: Error;
    loading: boolean;
    refreshing: boolean;
  }>({ loading: true, refreshing: false });
  let controller: AbortController | null = null;
  let hasData = false;
  let needsCatchUp = false;

  async function refreshActivity(): Promise<void> {
    controller?.abort();
    const current = new AbortController();
    controller = current;
    const id = modelId;
    const query = new URLSearchParams({
      model: id,
      page: String(page),
      limit: String(limit),
      sort,
      order,
    });
    appendActivityFilters(query, filters);
    activity.update((state) => ({
      ...state,
      loading: !hasData,
      refreshing: hasData,
    }));

    try {
      const response = await fetch(apiUrl(`/api/metrics/activity?${query}`), { signal: current.signal });
      if (!response.ok) throw new Error(`获取请求活动失败：HTTP ${response.status}`);
      const data = (await response.json()) as {
        data: ActivityLogEntry[];
        total: number;
        total_pages: number;
      };
      if (controller !== current) return;
      hasData = true;
      activity.set({ data, loading: false, refreshing: false });
    } catch (error) {
      if (controller !== current) return;
      if (current.signal.aborted) return;
      activity.update((state) => ({
        ...state,
        error: error instanceof Error ? error : new Error(String(error)),
        loading: false,
        refreshing: false,
      }));
    }
  }

  function requestCatchUpOrRefresh(): void {
    if (!get(pageVisible)) {
      needsCatchUp = true;
      return;
    }
    void refreshActivity();
  }

  // Only dependency-driven user changes (model, paging, sorting, filters)
  // trigger this fetch; no unconditional request runs on every effect pass.
  $effect(() => {
    modelId;
    page;
    limit;
    sort;
    order;
    filters;
    requestCatchUpOrRefresh();
  });

  $effect(() => {
    return onRevision(
      activityRevision,
      () => {
        // As on the main activity page, older pages stay put; page one follows
        // the live stream at most once every two seconds.
        if (page === 1) requestCatchUpOrRefresh();
      },
      { throttleMs: 2000 },
    );
  });

  $effect(() => {
    return pageVisible.subscribe((visible) => {
      if (!visible || !needsCatchUp) return;
      needsCatchUp = false;
      void refreshActivity();
    });
  });

  $effect(() => {
    return () => controller?.abort();
  });

  const modelInflightRequests = $derived(
    $inflightRequestEntries.filter((request) => request.model === modelId),
  );

  function setPage(nextPage: number): void {
    page = nextPage;
  }

  function setPageSize(nextLimit: number): void {
    limit = nextLimit;
    page = 1;
    storedPageSize.set(nextLimit);
  }

  function setSort(nextSort: string, nextOrder: "asc" | "desc"): void {
    sort = nextSort;
    order = nextOrder;
    page = 1;
  }

  function setFilters(nextFilters: ActivityFilters): void {
    filters = nextFilters;
    page = 1;
    storedFilters.set(nextFilters);
  }
</script>

<div class="flex flex-col gap-3">
  <div class="flex flex-wrap items-center justify-between gap-2">
    <div class="flex items-center gap-2">
      <h2 class="text-sm font-semibold">近期请求活动</h2>
      {#if $activity.refreshing}
        <Loader2 class="text-muted-foreground size-3.5 animate-spin" aria-label="刷新中" />
      {/if}
      {#if $connectionState === "disconnected"}
        <StatusBadge tone="neutral" size="sm">数据可能已过期</StatusBadge>
      {/if}
    </div>
    <Button href="#/activity?model={encodeURIComponent(modelId)}" variant="outline" size="sm">
      在请求活动中查看全部<ArrowRight />
    </Button>
  </div>

  {#if $activity.error && $activity.data}
    <InlineAlert tone="warning" title="请求活动刷新失败" description={$activity.error.message}>
      {#snippet action()}
        <Button variant="outline" size="sm" onclick={requestCatchUpOrRefresh}>重试</Button>
      {/snippet}
    </InlineAlert>
  {/if}

  {#if $activity.loading && !$activity.data}
    <div class="rounded-xl border bg-card"><SkeletonRows rows={6} /></div>
  {:else if $activity.error && !$activity.data}
    <ErrorState message={$activity.error.message} onretry={requestCatchUpOrRefresh} />
  {:else}
    <ActivityTable
      metrics={$activity.data?.data ?? []}
      inflightRequests={modelInflightRequests}
      storagePrefix="model-detail"
      showModelColumn={false}
      showPagination={true}
      {page}
      {limit}
      total={$activity.data?.total ?? 0}
      totalPages={$activity.data?.total_pages ?? 0}
      onPageChange={setPage}
      onPageSizeChange={setPageSize}
      {sort}
      {order}
      onSortChange={setSort}
      {filters}
      onFiltersChange={setFilters}
      compact={true}
      title="请求明细"
      emptyMessage="该模型暂无请求活动记录。可在在线测试中发送一条请求，或在请求活动页查看全部模型。"
    />
  {/if}
</div>
