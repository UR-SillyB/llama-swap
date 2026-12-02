<script lang="ts">
  import { push } from "svelte-spa-router";
  import { ChevronDown, ScrollText } from "@lucide/svelte";
  import { models } from "../stores/api";
  import type { LogSource } from "../lib/types";
  import { routeQuery, setQuery } from "../lib/urlState";
  import { persistentStore } from "../stores/persistent";
  import { screenWidth } from "../stores/theme";
  import {
    connectLogStreams,
    httpLogs,
    logConnectionState,
    proxyLogs,
    upstreamLogs,
  } from "../stores/logs";
  import LogPanel from "../components/LogPanel.svelte";
  import ResizablePanels from "../components/ResizablePanels.svelte";
  import { PageContainer, PageHeader, SegmentedControl } from "../components/kit/index.js";
  import { Button } from "$lib/components/ui/button/index.js";
  import * as DropdownMenu from "$lib/components/ui/dropdown-menu/index.js";

  type ViewMode = "panels" | "proxy" | "upstream" | "http";

  const VIEWS: readonly ViewMode[] = ["panels", "proxy", "upstream", "http"];

  const VIEW_OPTIONS = [
    { value: "panels", label: "双栏" },
    { value: "proxy", label: "代理" },
    { value: "upstream", label: "上游" },
    { value: "http", label: "HTTP" },
  ];

  const viewModeStore = persistentStore<ViewMode>("logviewer-view-mode", "panels");

  function validView(value: string | null): ViewMode | null {
    return VIEWS.includes(value as ViewMode) ? (value as ViewMode) : null;
  }

  // `?view=` is the source of truth (ui-redesign 5.2); the stored
  // logviewer-view-mode only provides the default when the URL has no view.
  let view = $derived(validView($routeQuery.get("view")) ?? $viewModeStore);

  // SegmentedControl binds to local state; both directions converge on setView.
  let selectedView = $state<ViewMode>("panels");

  $effect(() => {
    selectedView = view;
  });

  $effect(() => {
    if (selectedView !== view) setView(selectedView);
  });

  function setView(next: ViewMode): void {
    const value = validView(next) ?? "panels";
    viewModeStore.set(value);
    setQuery({ view: value });
  }

  // Only the streams the current view shows are connected. The connection is
  // closed when the view changes or the page is left, and after the page has
  // been hidden for 60 seconds (stores/logs.ts); it replays history on return.
  const streamsFor: Record<ViewMode, LogSource[]> = {
    panels: ["proxy", "upstream"],
    proxy: ["proxy"],
    upstream: ["upstream"],
    http: ["http"],
  };

  $effect(() => {
    return connectLogStreams(streamsFor[view] ?? streamsFor.panels);
  });

  let direction = $derived<"horizontal" | "vertical">(
    $screenWidth === "xs" || $screenWidth === "sm" ? "vertical" : "horizontal",
  );

  // 运行日志 › 模型日志 (5.5): jump straight to a model's logs tab. The menu
  // closes before navigating so focus is not left inside a closed popover.
  function openModelLogs(id: string): void {
    void push(`/models/${encodeURIComponent(id)}?tab=logs`);
  }

  let sortedModels = $derived([...$models].sort((a, b) => a.id.localeCompare(b.id)));
</script>

<PageContainer layout="workbench">
  <PageHeader compact title="运行日志" icon={ScrollText}>
    {#snippet actions()}
      <SegmentedControl
        options={VIEW_OPTIONS}
        bind:value={selectedView}
        size="sm"
        ariaLabel="日志视图"
      />
      <DropdownMenu.Root>
        <DropdownMenu.Trigger>
          {#snippet child({ props })}
            <Button {...props} variant="outline" size="sm" aria-label="查看模型日志">
              模型日志
              <ChevronDown class="size-3.5" />
            </Button>
          {/snippet}
        </DropdownMenu.Trigger>
        <DropdownMenu.Content align="end" class="max-h-72 overflow-auto">
          <DropdownMenu.Label>模型日志</DropdownMenu.Label>
          {#if sortedModels.length === 0}
            <DropdownMenu.Item disabled>暂无模型</DropdownMenu.Item>
          {:else}
            {#each sortedModels as model (model.id)}
              <DropdownMenu.Item onSelect={() => openModelLogs(model.id)}>
                <span class="min-w-0 truncate font-mono text-xs">{model.id}</span>
              </DropdownMenu.Item>
            {/each}
          {/if}
        </DropdownMenu.Content>
      </DropdownMenu.Root>
    {/snippet}
  </PageHeader>

  <div class="min-h-0 flex-1 px-4 pt-4 pb-4 sm:px-6 sm:pb-6">
    {#if view === "panels"}
      <ResizablePanels {direction} storageKey="logviewer-panel-group">
        {#snippet leftPanel()}
          <LogPanel
            id="proxy"
            title="代理服务日志 (Proxy)"
            logData={$proxyLogs}
            streamState={$logConnectionState}
            emptyHint="llama-swap 的启动、模型加载与请求转发等事件会出现在这里。"
          />
        {/snippet}
        {#snippet rightPanel()}
          <LogPanel
            id="upstream"
            title="模型进程日志 (Upstream)"
            logData={$upstreamLogs}
            streamState={$logConnectionState}
            emptyHint="模型进程（llama.cpp 等）的输出会出现在这里，加载一个模型即可看到。"
          />
        {/snippet}
      </ResizablePanels>
    {:else if view === "proxy"}
      <LogPanel
        id="proxy"
        title="代理服务日志 (Proxy)"
        logData={$proxyLogs}
            streamState={$logConnectionState}
        emptyHint="llama-swap 的启动、模型加载与请求转发等事件会出现在这里。"
      />
    {:else if view === "upstream"}
      <LogPanel
        id="upstream"
        title="模型进程日志 (Upstream)"
        logData={$upstreamLogs}
            streamState={$logConnectionState}
        emptyHint="模型进程（llama.cpp 等）的输出会出现在这里，加载一个模型即可看到。"
      />
    {:else}
      <LogPanel
        id="http"
        title="HTTP 请求日志"
        logData={$httpLogs}
            streamState={$logConnectionState}
        emptyHint="经过代理的 HTTP 请求记录会出现在这里。"
      />
    {/if}
  </div>
</PageContainer>
