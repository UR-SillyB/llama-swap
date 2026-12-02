<script lang="ts">
  import { onDestroy, untrack } from "svelte";
  import { derived } from "svelte/store";
  import { ArrowRight, BookOpen, Cat, Loader2 } from "@lucide/svelte";
  import { Button } from "$lib/components/ui/button/index.js";
  import { Tabs, TabsContent, TabsList, TabsTrigger } from "$lib/components/ui/tabs/index.js";
  import ActivityTable from "../components/ActivityTable.svelte";
  import {
    CodeBlock,
    CopyButton,
    EmptyState,
    ErrorState,
    InlineAlert,
    PageContainer,
    PageHeader,
    Panel,
    SkeletonRows,
    StatusBadge,
  } from "../components/kit/index.js";
  import { activityRevision, tailcatStatus } from "../stores/api";
  import { connectionState } from "../stores/theme";
  import { persistentStore } from "../stores/persistent";
  import { toast } from "../stores/toast.js";
  import { apiUrl } from "../lib/apiPath";
  import { onRevision } from "../lib/sseRefresh";
  import { peerConfigYaml } from "../lib/tailcatPeerConfig";
  import type { ActivityLogEntry, ActivityPage } from "../lib/types";

  const storedPageSize = persistentStore<number>("tailcat-activity-page-size", 25);

  let rows = $state<ActivityLogEntry[]>([]);
  let page = $state(1);
  // svelte-ignore state_referenced_locally
  let limit = $state($storedPageSize);
  let sort = $state("id");
  let order = $state<"asc" | "desc">("desc");
  let total = $state(0);
  let totalPages = $state(0);
  let loaded = $state(false);
  let loading = $state(false);
  let refreshing = $state(false);
  let activityError = $state("");
  let accessTab = $state("token");

  let requestID = 0;
  let activityController: AbortController | null = null;
  // Paging and sorting are user actions; automatic SSE refreshes stay quiet.
  let notifyOnError = false;

  const requestsEnabled = derived(
    [connectionState, tailcatStatus],
    ([$connectionState, $tailcatStatus]) => $connectionState === "connected" && $tailcatStatus.enabled,
  );

  // getActivity has no AbortSignal parameter. Keep its exact query contract
  // here so the in-flight request can still be cancelled on unmount.
  async function refreshActivity(notify = false): Promise<void> {
    const id = ++requestID;
    activityController?.abort();
    const controller = new AbortController();
    activityController = controller;

    loading = !loaded;
    refreshing = loaded;
    activityError = "";

    const query = new URLSearchParams({
      page: String(page),
      limit: String(limit),
      sort,
      order,
      src_prefix: "tc:",
    });

    try {
      const response = await fetch(apiUrl(`/api/metrics/activity?${query}`), { signal: controller.signal });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const activity = (await response.json()) as ActivityPage;
      if (id !== requestID || controller.signal.aborted) return;
      rows = activity.data;
      total = activity.total;
      totalPages = activity.total_pages;
      loaded = true;
    } catch (cause) {
      if (id !== requestID || controller.signal.aborted) return;
      const message = cause instanceof Error ? cause.message : "未知错误";
      activityError = message;
      if (notify) toast.error(`加载组网请求失败：${message}`);
    } finally {
      if (id === requestID) {
        loading = false;
        refreshing = false;
        if (activityController === controller) activityController = null;
      }
    }
  }

  function setPage(next: number): void {
    notifyOnError = true;
    page = next;
  }

  function setPageSize(next: number): void {
    notifyOnError = true;
    limit = next;
    page = 1;
    storedPageSize.set(next);
  }

  function setSort(nextSort: string, nextOrder: "asc" | "desc"): void {
    notifyOnError = true;
    sort = nextSort;
    order = nextOrder;
    page = 1;
  }

  // Mount, reconnect and paging/sorting changes each load once. A disabled
  // listener never issues activity requests.
  $effect(() => {
    const enabled = $requestsEnabled;
    page;
    limit;
    sort;
    order;
    untrack(() => {
      if (!enabled) {
        activityController?.abort();
        return;
      }
      const notify = notifyOnError;
      notifyOnError = false;
      void refreshActivity(notify);
    });
  });

  // 组网请求只跟随 activityRevision，节流 2 秒；隐藏时暂停，恢复可见补一次。
  $effect(() =>
    onRevision(
      activityRevision,
      () => {
        if (page === 1) void refreshActivity();
      },
      { throttleMs: 2000, enabled: requestsEnabled },
    ),
  );

  onDestroy(() => {
    requestID++;
    activityController?.abort();
  });
</script>

<PageContainer layout="dashboard">
  <PageHeader
    title="Tailcat 组网"
    description="通过 Tailcat 将其他设备作为节点接入，并查看经过本节点的远程请求。"
    icon={Cat}
  >
    {#snippet meta()}
      {#if $tailcatStatus.enabled}
        <StatusBadge tone="success" dot>已启用</StatusBadge>
        {#if $tailcatStatus.address}
          <span class="inline-flex min-w-0 items-center gap-1">
            <span class="truncate font-mono text-xs" title={$tailcatStatus.address}>{$tailcatStatus.address}</span>
            <CopyButton text={$tailcatStatus.address} label="复制连接地址" size="icon-xs" />
          </span>
        {/if}
      {:else}
        <StatusBadge tone="neutral">未启用</StatusBadge>
      {/if}
    {/snippet}
  </PageHeader>

  {#if !$tailcatStatus.enabled}
    <Panel>
      <EmptyState
        icon={Cat}
        title="Tailcat 组网未启用"
        description="当前配置没有启用 Tailcat 监听器。启用后，可在这里获取连接令牌、分享节点配置并查看组网请求。"
      >
        {#snippet action()}
          <Button href="#/help" size="sm">
            <BookOpen class="size-4" />
            查看文档
          </Button>
        {/snippet}
      </EmptyState>
    </Panel>
  {:else}
    <Panel title="接入" description="其他设备使用连接令牌或 peers 配置片段接入本节点。">
      <Tabs bind:value={accessTab}>
        <TabsList variant="line">
          <TabsTrigger value="token">连接令牌</TabsTrigger>
          <TabsTrigger value="peer-config">节点配置</TabsTrigger>
        </TabsList>

        <TabsContent value="token" class="mt-4 flex flex-col gap-2">
          <p class="text-muted-foreground text-sm">
            此令牌区分大小写，请妥善保管：任何持有该令牌的人均可尝试连接到此节点。
          </p>
          {#if $tailcatStatus.address}
            <CodeBlock code={$tailcatStatus.address} title="连接令牌" masked wrap />
          {:else}
            <p class="text-muted-foreground text-sm">服务器尚未提供连接令牌。</p>
          {/if}
        </TabsContent>

        <TabsContent value="peer-config" class="mt-4 flex flex-col gap-2">
          {#if $tailcatStatus.models.length === 0}
            <p class="text-muted-foreground text-sm">
              此 Tailcat 监听器尚未暴露任何模型，暂无可分享的配置。
            </p>
          {:else}
            <p class="text-muted-foreground text-sm">
              复制即可粘贴的 peers 配置片段（含已暴露模型列表），供其他设备写入其配置文件以通过本服务路由请求。
            </p>
            <CodeBlock
              code={peerConfigYaml($tailcatStatus.address, $tailcatStatus.models)}
              language="yaml"
              title="peers 配置片段"
              masked
              maxHeight="20rem"
            />
          {/if}
        </TabsContent>
      </Tabs>
    </Panel>

    <Panel title="组网请求" description="仅显示来源以 tc: 开头的 Tailcat 远程请求。" flush>
      {#snippet actions()}
        {#if $connectionState === "disconnected" && loaded}
          <StatusBadge tone="neutral" size="sm">数据可能已过期</StatusBadge>
        {/if}
        {#if refreshing}
          <Loader2 class="text-muted-foreground size-3.5 animate-spin" aria-label="正在刷新" />
        {/if}
        <Button variant="outline" size="sm" href="#/activity?src=tc:">
          在请求活动中查看
          <ArrowRight class="size-3.5" />
        </Button>
      {/snippet}

      {#if activityError && !loaded}
        <ErrorState
          title="加载组网请求失败"
          message={activityError}
          onretry={() => void refreshActivity(true)}
        />
      {:else if loading && !loaded}
        <SkeletonRows rows={6} />
      {:else}
        {#if activityError}
          <InlineAlert tone="destructive" title="刷新组网请求失败" description={activityError} class="m-3">
            {#snippet action()}
              <Button variant="outline" size="xs" onclick={() => void refreshActivity(true)}>重试</Button>
            {/snippet}
          </InlineAlert>
        {/if}
        <ActivityTable
          metrics={rows}
          storagePrefix="tailcat-activity"
          showModelColumn={true}
          showSourceColumn={true}
          showInflight={false}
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
          emptyMessage="暂无 Tailcat 请求活动记录"
          cardClass="rounded-none border-0 [--activity-table-max-h:60vh]"
        />
      {/if}
    </Panel>
  {/if}
</PageContainer>
