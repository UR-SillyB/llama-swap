<script lang="ts">
  import { params, location as routerLocation } from "svelte-spa-router";
  import { untrack } from "svelte";
  import { get } from "svelte/store";
  import { ArrowUpRight, CircleAlert, Loader2, MessageSquareCode, SearchX } from "@lucide/svelte";
  import { Button } from "$lib/components/ui/button/index.js";
  import * as Tabs from "$lib/components/ui/tabs/index.js";
  import { appForModel } from "$lib/apps.js";
  import {
    CopyButton,
    EmptyState,
    InlineAlert,
    ModelStateBadge,
    PageContainer,
    PageHeader,
    Panel,
    SkeletonRows,
    StatusBadge,
  } from "../components/kit/index.js";
  import BackButton from "../components/shell/BackButton.svelte";
  import ModelActivityTab from "../components/model/ModelActivityTab.svelte";
  import ModelLogsTab from "../components/model/ModelLogsTab.svelte";
  import ModelDetailsTab from "../components/model/ModelDetailsTab.svelte";
  import ModelActionsMenu from "../components/model/ModelActionsMenu.svelte";
  import ModelLoadButton from "../components/ModelLoadButton.svelte";
  import { models, pinModel, resetModelBreaker } from "../stores/api";
  import { loadingMessage, loadingPercent } from "../stores/modelLoad";
  import { connectionState } from "../stores/theme";
  import { now1s } from "../stores/clock";
  import { toast } from "../stores/toast";
  import { formatAbsoluteTime, formatUptime } from "../lib/format";
  import { readQuery, readQueryValue, routeQuery, setQuery } from "../lib/urlState";
  import type { Model } from "../lib/types";

  let modelId = $derived($params?.id ?? "");

  const detailTabs = ["activity", "logs", "details"] as const;
  type DetailTab = (typeof detailTabs)[number];
  function isDetailTab(value: string | null): value is DetailTab {
    return value !== null && detailTabs.includes(value as DetailTab);
  }

  // The ?tab= parameter wins on entry; afterwards both follow the user, so
  // log links (#/models/<id>?tab=logs) deep-link and switching tabs stays
  // shareable without spamming the history stack (setQuery replaces).
  let tab = $state<DetailTab>(isDetailTab(readQueryValue("tab")) ? (readQueryValue("tab") as DetailTab) : "activity");

  $effect(() => {
    // Only $routeQuery is tracked: URL adoption must never clobber fresher
    // local tab state with a stale querystring read.
    const urlTab = $routeQuery.get("tab");
    untrack(() => {
      const next = isDetailTab(urlTab) ? urlTab : "activity";
      if (tab !== next) tab = next;
    });
  });

  $effect(() => {
    // The router updates its stores before swapping the rendered component,
    // so this effect can flush while the hash already points elsewhere.
    // Guard with the same location store setQuery() merges against.
    if (!get(routerLocation).startsWith("/models/")) return;
    const current = readQuery();
    const currentTab = current.get("tab");
    if (currentTab === tab) return;
    setQuery({ tab }, { replace: true });
  });

  // Resolve the route param by ID, then by alias, so selector targets and
  // alias links land on the same detail page.
  let model = $derived<Model | undefined>(
    $models.find((candidate) => candidate.id === modelId) ??
      $models.find((candidate) => candidate.aliases?.includes(modelId)),
  );
  let resolvedId = $derived(model?.id ?? modelId);
  // The app this model serves, if any (ui-redesign 12.10): a full-page link
  // out of the console. "打开 AI 创作台" keeps the space before a Latin word.
  let app = $derived(appForModel(resolvedId));
  let appLabel = $derived(app ? "打开" + (/^[A-Za-z]/.test(app.title) ? " " : "") + app.title : "");
  let displayName = $derived(model ? model.name || model.id : modelId);
  let encodedId = $derived(encodeURIComponent(resolvedId));
  let percent = $derived(loadingPercent(model));
  let message = $derived(loadingMessage(model));

  // Uptime ticks on the shared one-second clock (8.3) instead of a private
  // setInterval; readyAt is anchored to this browser's clock.
  let uptime = $derived.by(() => {
    if (model?.readyAt === undefined) return "";
    return formatUptime(Math.max(0, $now1s - model.readyAt));
  });
  let readyTitle = $derived(model?.readySince ? `就绪时间：${formatAbsoluteTime(model.readySince)}` : undefined);

  let pinning = $state(false);
  let resetting = $state(false);

  async function togglePin(): Promise<void> {
    if (!model || pinning) return;
    pinning = true;
    try {
      const result = await pinModel(resolvedId, !model.pinned);
      toast.success(result.pinned ? `已固定模型 ${displayName}` : `已取消固定模型 ${displayName}`);
    } catch (error) {
      toast.error(`固定模型失败：${error instanceof Error ? error.message : String(error)}`);
    } finally {
      pinning = false;
    }
  }

  async function resetBreaker(): Promise<void> {
    if (!model || resetting) return;
    resetting = true;
    try {
      await resetModelBreaker(resolvedId);
      toast.success(`已重置模型 ${displayName} 的熔断状态`);
    } catch (error) {
      toast.error(`重置熔断失败：${error instanceof Error ? error.message : String(error)}`);
    } finally {
      resetting = false;
    }
  }
</script>

<PageContainer layout="detail">
  {#if model}
    <Tabs.Root
      value={tab}
      onValueChange={(value) => value && (tab = value as DetailTab)}
      class="contents"
    >
      <PageHeader title={displayName}>
        {#snippet leading()}
          <BackButton fallback="/models" />
        {/snippet}

        {#snippet meta()}
          <ModelStateBadge {model} />
          {#if uptime}
            <span class="tabular-nums" title={readyTitle}>运行 {uptime}</span>
          {/if}
          {#if $connectionState === "disconnected"}
            <StatusBadge tone="neutral">数据可能已过期</StatusBadge>
          {/if}
        {/snippet}

        {#snippet actions()}
          {#if app}
            {@const Icon = app.icon}
            <Button variant="outline" size="sm" href={app.href}>
              <Icon />{appLabel}
              <ArrowUpRight class="text-subtle-foreground" aria-hidden="true" />
            </Button>
          {/if}
          <Button variant="outline" size="sm" href="#/playground?tab=chat&model={encodedId}">
            <MessageSquareCode />在线测试
          </Button>
          {#if !model.peerID}
            <ModelLoadButton {model} showLabel size="sm" />
          {/if}
          <ModelActionsMenu {model} detail {pinning} {resetting} onpin={togglePin} onreset={resetBreaker} />
        {/snippet}

        {#snippet tabs()}
          <Tabs.List
            variant="underline"
            class="max-w-full justify-start overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          >
            <Tabs.Trigger value="activity" class="flex-none px-3">请求活动</Tabs.Trigger>
            <Tabs.Trigger value="logs" class="flex-none px-3">运行日志</Tabs.Trigger>
            <Tabs.Trigger value="details" class="flex-none px-3">详情</Tabs.Trigger>
          </Tabs.List>
        {/snippet}
      </PageHeader>

      <Panel class="relative gap-0 overflow-hidden">
        <div class="flex flex-col gap-2">
          <div class="flex min-w-0 flex-wrap items-center gap-1.5 text-sm">
            <span class="text-muted-foreground shrink-0 text-xs">ID</span>
            <span class="min-w-0 truncate font-mono" title={model.id}>{model.id}</span>
            <CopyButton text={model.id} label={`复制模型 ID ${model.id}`} size="icon-xs" />
            {#if !model.peerID && model.port}
              <span class="text-muted-foreground text-xs tabular-nums">端口 {model.port}</span>
            {/if}
          </div>

          {#if model.aliases?.length}
            <div class="flex min-w-0 flex-wrap items-center gap-1.5 text-xs">
              <span class="text-muted-foreground shrink-0">别名</span>
              {#each model.aliases as alias (alias)}
                <span class="bg-muted text-foreground inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 font-mono">
                  {alias}
                  <CopyButton text={alias} label={`复制别名 ${alias}`} size="icon-xs" />
                </span>
              {/each}
            </div>
          {/if}

          {#if model.description}
            <p class="text-muted-foreground text-sm">{model.description}</p>
          {/if}

          {#if message}
            <p class="text-muted-foreground text-xs break-words" title={message}>{message}</p>
          {/if}

          {#if model.start_error}
            <InlineAlert tone="destructive" title="模型启动失败" description={model.start_error} />
          {/if}
        </div>

        {#if model.state === "starting"}
          <!-- Progress only animates while a load is actually in flight. -->
          <div class="bg-muted absolute inset-x-0 bottom-0 h-1" aria-hidden="true">
            {#if percent !== undefined}
              <div class="bg-warning h-full transition-[width] duration-500" style:width="{percent}%"></div>
            {:else}
              <div class="bg-warning h-full w-full animate-pulse"></div>
            {/if}
          </div>
        {/if}
      </Panel>

      <!-- Tabs.Content keeps inactive panels mounted-hidden, so each tab body
           is additionally gated on the selected tab to stop hidden fetches
           (the log stream, SSE refreshes) while it is not visible. -->
      <Tabs.Content value="activity" class="flex flex-col gap-3">
        {#if tab === "activity"}
          <ModelActivityTab modelId={resolvedId} />
        {/if}
      </Tabs.Content>

      <Tabs.Content value="logs">
        {#if tab === "logs"}
          <ModelLogsTab modelId={resolvedId} active={tab === "logs"} />
        {/if}
      </Tabs.Content>

      <Tabs.Content value="details">
        {#if tab === "details"}
          <Panel title="详细信息" description="来自模型配置与运行状态，两列排布。">
            <ModelDetailsTab {model} />
          </Panel>
        {/if}
      </Tabs.Content>
    </Tabs.Root>
  {:else if $models.length === 0 && $connectionState === "connecting"}
    <PageHeader title="模型详情">
      {#snippet leading()}
        <BackButton fallback="/models" />
      {/snippet}

      {#snippet meta()}
        <span class="inline-flex items-center gap-1.5">
          <Loader2 class="size-3.5 animate-spin" />
          正在获取模型列表…
        </span>
      {/snippet}
    </PageHeader>
    <Panel title={modelId} flush><SkeletonRows rows={4} /></Panel>
  {:else}
    <PageHeader title="模型详情">
      {#snippet leading()}
        <BackButton fallback="/models" />
      {/snippet}
    </PageHeader>
    <Panel>
      <EmptyState
        icon={SearchX}
        title={`未找到模型 ${modelId}`}
        description="它可能已从配置中移除，或者这个链接已失效。"
      >
        {#snippet action()}
          <Button href="#/models">返回模型列表</Button>
          <Button variant="outline" href="#/activity">请求活动</Button>
        {/snippet}
      </EmptyState>
      {#if $connectionState === "disconnected"}
        <div class="flex justify-center pb-4">
          <StatusBadge tone="neutral" size="sm">
            <CircleAlert class="size-3" />
            连接已断开，模型列表可能尚未加载
          </StatusBadge>
        </div>
      {/if}
    </Panel>
  {/if}
</PageContainer>
