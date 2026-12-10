<script lang="ts">
  import { untrack } from "svelte";
  import { get } from "svelte/store";
  import { location as routerLocation } from "svelte-spa-router";
  import {
    Boxes,
    ChevronDown,
    Ellipsis,
    Loader2,
    Pause,
    Play,
    PowerOff,
    SlidersHorizontal,
  } from "@lucide/svelte";
  import { Button } from "$lib/components/ui/button/index.js";
  import * as DropdownMenu from "$lib/components/ui/dropdown-menu/index.js";
  import * as Tabs from "$lib/components/ui/tabs/index.js";
  import {
    ConfirmDialog,
    EmptyState,
    ErrorState,
    PageContainer,
    PageHeader,
    Panel,
    SearchInput,
    SegmentedControl,
    SkeletonRows,
    StatusBadge,
    Toolbar,
  } from "../components/kit/index.js";
  import ModelRow from "../components/model/ModelRow.svelte";
  import ModelGroupPanel from "../components/model/ModelGroupPanel.svelte";
  import PeersTab from "../components/model/PeersTab.svelte";
  import SelectorsTab from "../components/model/SelectorsTab.svelte";
  import ProfilesTab from "../components/model/ProfilesTab.svelte";
  import {
    filterModels,
    isModelStatusFilter,
    type ModelStatusFilter,
  } from "../components/model/modelFilters";
  import {
    fetchPlaygroundModels,
    inferencePaused,
    models,
    pauseInference,
    profiles,
    resumeInference,
    selectorModels,
    unloadAllModels,
  } from "../stores/api";
  import {
    groupByClass,
    modelsDashTab,
    showCapabilityTags,
    showUnlistedModels as showUnlisted,
    type ModelsDashTab,
  } from "../stores/modelDisplay";
  import { connectionState } from "../stores/theme";
  import { createResource } from "../lib/resource";
  import { groupModelsByClass, modelClassLabels } from "../lib/modelClasses";
  import { readQuery, readQueryValue, routeQuery, setQuery } from "../lib/urlState";
  import type { Model } from "../lib/types";
  import { toast } from "../stores/toast";
  import { pauseInferenceConfirm, resumeInferenceConfirm, unloadAllConfirm } from "../lib/inference";

  const tabIds: ModelsDashTab[] = ["local", "peers", "selectors", "profiles"];
  function isTab(value: string | null): value is ModelsDashTab {
    return value !== null && tabIds.includes(value as ModelsDashTab);
  }

  function initialTab(): ModelsDashTab {
    const fromURL = readQueryValue("tab");
    return isTab(fromURL) ? fromURL : get(modelsDashTab);
  }

  // URL state wins on entry. Afterwards the tab store and URL follow the
  // user's selection, so both a stored default and a shareable link work.
  let selectedTab = $state<ModelsDashTab>(initialTab());
  let search = $state(readQueryValue("q") ?? "");
  const initialStatus = readQueryValue("status");
  let statusFilter = $state<ModelStatusFilter>(isModelStatusFilter(initialStatus) ? initialStatus : "all");

  $effect(() => {
    // $routeQuery is the only tracked dependency: the URL is the authority for
    // adoption (entry, back/forward, shared links), and the local state values
    // are read untracked so this effect can never clobber fresher user input
    // with a stale URL read.
    const query = $routeQuery;
    untrack(() => {
      const urlTab = query.get("tab");
      const nextTab = isTab(urlTab) ? urlTab : get(modelsDashTab);
      if (selectedTab !== nextTab) selectedTab = nextTab;

      const urlSearch = query.get("q") ?? "";
      if (search !== urlSearch) search = urlSearch;

      const urlStatus = query.get("status");
      const nextStatus = isModelStatusFilter(urlStatus) ? urlStatus : "all";
      if (statusFilter !== nextStatus) statusFilter = nextStatus;
    });
  });

  $effect(() => {
    const tab = selectedTab;
    const queryText = search;
    const status = statusFilter;
    // The router updates its location/querystring stores before it swaps the
    // rendered component, so this page's effects can flush while the hash
    // already points at another route. setQuery() itself merges against
    // get(location), so guarding on that same store is exact: once the hash
    // leaves /models this page stops writing the querystring.
    if (get(routerLocation) !== "/models") return;
    if (get(modelsDashTab) !== tab) modelsDashTab.set(tab);

    const current = readQuery();
    const currentStatus = isModelStatusFilter(current.get("status")) ? current.get("status") : "all";
    if (
      current.get("tab") === tab &&
      (current.get("q") ?? "") === queryText &&
      currentStatus === status
    ) {
      return;
    }
    setQuery(
      {
        tab,
        q: queryText || null,
        status: status === "all" ? null : status,
      },
      { replace: true },
    );
  });

  // Keep api.ts's single-flight /v1/models behavior: Playground, Help and this
  // page still share fetchPlaygroundModels(). The resource adds a 30s cache
  // and an abortable subscription lifecycle for this route.
  const playgroundCatalog = createResource<Model[]>(
    "playground-models",
    async (signal) => {
      const result = await fetchPlaygroundModels();
      if (signal.aborted) throw new DOMException("Aborted", "AbortError");
      return result;
    },
    { staleMs: 30_000 },
  );

  const visibleModels = $derived($showUnlisted ? $models : $models.filter((model) => !model.unlisted));
  const localModels = $derived(visibleModels.filter((model) => !model.peerID));
  const peerModels = $derived(visibleModels.filter((model) => model.peerID));
  const filteredLocalModels = $derived(filterModels(localModels, search, statusFilter));
  const localClassGroups = $derived(
    groupModelsByClass(filteredLocalModels).filter((group) => group.models.length > 0),
  );
  const sortedLocalModels = $derived(
    [...filteredLocalModels].sort((a, b) => a.id.localeCompare(b.id, undefined, { numeric: true })),
  );
  const readyCount = $derived($models.filter((model) => model.state === "ready").length);
  const hasLocalFilter = $derived(Boolean(search.trim()) || statusFilter !== "all");

  // Named tabItems so it never collides with the {#snippet tabs()} block.
  const tabItems = $derived([
    { id: "local" as const, label: "本地", count: localModels.length },
    { id: "peers" as const, label: "节点", count: peerModels.length },
    { id: "selectors" as const, label: "选择器", count: $selectorModels.length },
    { id: "profiles" as const, label: "配置方案", count: $profiles.length },
  ]);

  let pauseDialogOpen = $state(false);
  let unloadDialogOpen = $state(false);
  let togglingPause = $state(false);
  let unloadingAll = $state(false);

  async function confirmTogglePause(): Promise<void> {
    if (togglingPause) return;
    togglingPause = true;
    try {
      if ($inferencePaused) {
        await resumeInference();
        toast.success("已恢复推理");
      } else {
        await pauseInference();
        toast.success("已暂停推理并卸载本地模型");
      }
    } catch (error) {
      toast.error(`切换推理状态失败：${error instanceof Error ? error.message : String(error)}`);
    } finally {
      togglingPause = false;
    }
  }

  async function confirmUnloadAll(): Promise<void> {
    if (unloadingAll) return;
    unloadingAll = true;
    try {
      await unloadAllModels();
      toast.success(`已卸载 ${readyCount} 个已就绪的模型`);
    } catch (error) {
      toast.error(`卸载全部模型失败：${error instanceof Error ? error.message : String(error)}`);
    } finally {
      unloadingAll = false;
    }
  }
</script>

{#snippet localRows(items: Model[])}
  <div class="divide-y divide-border">
    {#each items as model (model.id)}
      <ModelRow {model} showCapabilities={$showCapabilityTags} />
    {/each}
  </div>
{/snippet}

{#snippet displayCheckboxes()}
  <DropdownMenu.CheckboxItem
    checked={$groupByClass}
    onCheckedChange={(value) => groupByClass.set(Boolean(value))}
    closeOnSelect={false}
  >
    <span class="flex-1">按类别分组</span>
  </DropdownMenu.CheckboxItem>
  <DropdownMenu.CheckboxItem
    checked={$showUnlisted}
    onCheckedChange={(value) => showUnlisted.set(Boolean(value))}
    closeOnSelect={false}
  >
    <span class="flex-1">显示未列出模型</span>
    <span class="text-muted-foreground text-xs tabular-nums">
      {$models.filter((model) => model.unlisted).length}
    </span>
  </DropdownMenu.CheckboxItem>
  <DropdownMenu.CheckboxItem
    checked={$showCapabilityTags}
    onCheckedChange={(value) => showCapabilityTags.set(Boolean(value))}
    closeOnSelect={false}
  >
    <span class="flex-1">显示能力标签</span>
  </DropdownMenu.CheckboxItem>
{/snippet}

<PageContainer layout="dashboard">
  <Tabs.Root value={selectedTab} onValueChange={(value) => value && (selectedTab = value as ModelsDashTab)}>
    <PageHeader title="模型调度" description="管理本地模型、节点、选择器和配置方案。" icon={Boxes}>
      {#snippet meta()}
        <StatusBadge tone="success" dot>{readyCount} 个就绪</StatusBadge>
        <span class="tabular-nums">共 {$models.length} 个</span>
      {/snippet}

      {#snippet actions()}
        <div class="hidden flex-wrap items-center gap-2 sm:flex">
          <DropdownMenu.Root>
            <DropdownMenu.Trigger>
              {#snippet child({ props })}
                <Button {...props} variant="outline" size="sm">
                  <SlidersHorizontal />显示选项<ChevronDown />
                </Button>
              {/snippet}
            </DropdownMenu.Trigger>
            <DropdownMenu.Content align="end" class="min-w-52">
              <DropdownMenu.Label class="text-xs font-medium">显示选项</DropdownMenu.Label>
              {@render displayCheckboxes()}
            </DropdownMenu.Content>
          </DropdownMenu.Root>

          <Button variant="outline" size="sm" onclick={() => (pauseDialogOpen = true)} disabled={togglingPause}>
            {#if togglingPause}
              <Loader2 class="animate-spin" />
            {:else if $inferencePaused}
              <Play />
            {:else}
              <Pause />
            {/if}
            {$inferencePaused ? "恢复推理" : "暂停推理"}
          </Button>
          <Button
            variant="outline"
            size="sm"
            onclick={() => (unloadDialogOpen = true)}
            disabled={readyCount === 0 || unloadingAll}
          >
            {#if unloadingAll}<Loader2 class="animate-spin" />{:else}<PowerOff />{/if}
            全部卸载
          </Button>
        </div>

        <!-- Phone actions collapse into one menu, including display options. -->
        <div class="sm:hidden">
          <DropdownMenu.Root>
            <DropdownMenu.Trigger>
              {#snippet child({ props })}
                <Button {...props} variant="outline" size="icon-sm" aria-label="模型页操作" title="模型页操作">
                  <Ellipsis />
                </Button>
              {/snippet}
            </DropdownMenu.Trigger>
            <DropdownMenu.Content align="end" class="min-w-56">
              <DropdownMenu.Label class="text-xs font-medium">显示选项</DropdownMenu.Label>
              {@render displayCheckboxes()}
              <DropdownMenu.Separator />
              <DropdownMenu.Item disabled={togglingPause} onSelect={() => (pauseDialogOpen = true)}>
                {#if $inferencePaused}<Play />恢复推理{:else}<Pause />暂停推理{/if}
              </DropdownMenu.Item>
              <DropdownMenu.Item
                variant="destructive"
                disabled={readyCount === 0 || unloadingAll}
                onSelect={() => (unloadDialogOpen = true)}
              >
                <PowerOff />全部卸载
              </DropdownMenu.Item>
            </DropdownMenu.Content>
          </DropdownMenu.Root>
        </div>
      {/snippet}

      {#snippet tabs()}
        <Tabs.List
          variant="underline"
          class="max-w-full justify-start overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {#each tabItems as tab (tab.id)}
            <Tabs.Trigger value={tab.id} class="flex-none px-3">
              {tab.label}
              <span class="text-muted-foreground text-xs tabular-nums">{tab.count}</span>
            </Tabs.Trigger>
          {/each}
        </Tabs.List>
      {/snippet}
    </PageHeader>

    <Toolbar>
      {#snippet start()}
        <SearchInput
          bind:value={search}
          pageSearch
          placeholder="搜索模型名或 ID"
          label="搜索模型名或 ID"
          class="w-full sm:w-80"
        />
      {/snippet}
      {#snippet end()}
        <SegmentedControl
          bind:value={statusFilter}
          ariaLabel="按模型状态筛选"
          options={[
            { value: "all", label: "全部" },
            { value: "ready", label: "就绪" },
            { value: "stopped", label: "未加载" },
          ]}
        />
      {/snippet}
    </Toolbar>

    <Tabs.Content value="local" class="flex flex-col gap-4">
      {#if $models.length === 0 && $connectionState === "connecting"}
        <Panel title="本地模型" flush><SkeletonRows rows={5} /></Panel>
      {:else if $models.length === 0 && $connectionState === "disconnected"}
        <Panel title="本地模型">
          <ErrorState
            message="与服务器的事件流已断开，暂时无法获取模型列表。"
            onretry={() => window.location.reload()}
          />
        </Panel>
      {:else if filteredLocalModels.length === 0}
        <Panel title="本地模型">
          <EmptyState
            icon={Boxes}
            title={hasLocalFilter ? "没有匹配的本地模型" : "暂无本地模型"}
            description={hasLocalFilter
              ? "调整搜索词或状态筛选后再试。"
              : "在配置文件中添加 models 后，本地模型会显示在这里。"}
          />
        </Panel>
      {:else if $groupByClass}
        {#each localClassGroups as group (group.class)}
          <ModelGroupPanel
            sectionId={group.class}
            title={modelClassLabels[group.class]}
            count={group.models.length}
            readyCount={group.models.filter((m) => m.state === "ready").length}
            stale={$connectionState === "disconnected"}
          >
            {@render localRows(group.models)}
          </ModelGroupPanel>
        {/each}
      {:else}
        <ModelGroupPanel
          sectionId="local"
          title="本地模型"
          count={sortedLocalModels.length}
          readyCount={sortedLocalModels.filter((m) => m.state === "ready").length}
          stale={$connectionState === "disconnected"}
        >
          {@render localRows(sortedLocalModels)}
        </ModelGroupPanel>
      {/if}
    </Tabs.Content>

    <!-- Tabs.Content here keeps inactive panels mounted-hidden, so the heavy
         tabs are also gated on the selected tab: the peers poll and the
         /v1/models fetch must only run while their tab is visible (8.3). -->
    <Tabs.Content value="peers" class="flex flex-col gap-4">
      {#if selectedTab === "peers"}
        <PeersTab
          models={peerModels}
          {search}
          {statusFilter}
          showCapabilities={$showCapabilityTags}
        />
      {/if}
    </Tabs.Content>

    <Tabs.Content value="selectors">
      {#if selectedTab === "selectors"}
        <SelectorsTab
          models={$selectorModels}
          {search}
          loading={$playgroundCatalog.loading}
          refreshing={$playgroundCatalog.refreshing}
          error={$playgroundCatalog.error}
          onretry={() => void playgroundCatalog.refresh(true)}
        />
      {/if}
    </Tabs.Content>

    <Tabs.Content value="profiles" class="flex flex-col gap-4">
      {#if selectedTab === "profiles"}
        <ProfilesTab
          profiles={$profiles}
          {search}
          loading={$connectionState === "connecting"}
        />
      {/if}
    </Tabs.Content>
  </Tabs.Root>

  <ConfirmDialog
    bind:open={pauseDialogOpen}
    title={$inferencePaused ? resumeInferenceConfirm.title : pauseInferenceConfirm.title}
    description={$inferencePaused ? resumeInferenceConfirm.description : pauseInferenceConfirm.description}
    confirmLabel={$inferencePaused ? resumeInferenceConfirm.confirmLabel : pauseInferenceConfirm.confirmLabel}
    loading={togglingPause}
    onconfirm={confirmTogglePause}
  />
  <ConfirmDialog
    bind:open={unloadDialogOpen}
    title={unloadAllConfirm(readyCount).title}
    description={unloadAllConfirm(readyCount).description}
    confirmLabel={unloadAllConfirm(readyCount).confirmLabel}
    tone="destructive"
    loading={unloadingAll}
    onconfirm={confirmUnloadAll}
  />
</PageContainer>
