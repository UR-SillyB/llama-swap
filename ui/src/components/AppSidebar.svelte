<script lang="ts">
  import { link } from "svelte-spa-router";
  import { FerrisWheel, Boxes, Activity, Cat, ScrollText, Gauge, Cpu, Sun, Moon, Monitor, ChevronRight, Settings, CircleQuestionMark, Network } from "@lucide/svelte";
  import * as Sidebar from "$lib/components/ui/sidebar/index.js";
  import * as Collapsible from "$lib/components/ui/collapsible/index.js";
  import { Button } from "$lib/components/ui/button/index.js";
  import { toggleTheme, themeMode, appTitle } from "../stores/theme";
  import { currentRoute } from "../stores/route";
  import { playgroundActivity, docsAgentStreaming } from "../stores/playgroundActivity";
  import { performanceEnabled, models, tailcatStatus, helpAgentEnabled } from "../stores/api";
  import { showUnlistedModels, groupByClass } from "../stores/modelDisplay";
  import { modelsMenuOpen, peersMenuOpen, modelsGroupsCollapsed } from "../stores/sidebar";
  import { groupModelsByClass, modelClassLabels, sectionStatusDotColor } from "../lib/modelClasses";
  import type { Model } from "../lib/types";
  import { isComposingKey } from "../lib/ime";
  import { groupModelsByPeer, peerLocalModelID } from "../lib/modelUtils";
  import ConnectionStatus from "./ConnectionStatus.svelte";
  import MiddleTruncate from "./MiddleTruncate.svelte";

  function handleTitleChange(newTitle: string): void {
    const sanitized = newTitle.replace(/\n/g, "").trim().substring(0, 64) || "llama-swap";
    appTitle.set(sanitized);
  }

  function handleKeyDown(e: KeyboardEvent): void {
    if (e.key === "Enter" && !isComposingKey(e)) {
      e.preventDefault();
      const target = e.currentTarget as HTMLElement;
      handleTitleChange(target.textContent || "llama-swap");
      target.blur();
    }
  }

  function handleBlur(e: FocusEvent): void {
    const target = e.currentTarget as HTMLElement;
    handleTitleChange(target.textContent || "llama-swap");
  }

  function isActive(path: string, current: string): boolean {
    return path === "/" ? current === "/" : current.startsWith(path);
  }

  // On small viewports the sidebar is an overlay drawer; collapse it when
  // navigation changes the page so the page is not hidden behind it.
  const sidebarCtx = Sidebar.useSidebar();
  let previousRoute = "";
  $effect(() => {
    const route = $currentRoute;
    if (route !== previousRoute) {
      previousRoute = route;
      if (sidebarCtx.isMobile) sidebarCtx.setOpenMobile(false);
    }
  });

  let visibleLocalModels = $derived(
    $models.filter((model) => !model.peerID && ($showUnlistedModels || !model.unlisted)),
  );
  let visiblePeerModels = $derived(
    $models.filter((model) => model.peerID && ($showUnlistedModels || !model.unlisted)),
  );
  // Category groups for the Models sub-menu, non-empty ones only, in
  // MODEL_CLASS_ORDER - the same grouping the Models dashboard uses.
  let peerGroups = $derived(groupModelsByPeer(visiblePeerModels));
  // A peer model's detail page highlights Peers rather than Models.
  let peerModelRoute = $derived.by(() => {
    if (!$currentRoute.startsWith("/models/")) return false;
    let id: string;
    try {
      id = decodeURIComponent($currentRoute.slice("/models/".length));
    } catch {
      return false;
    }
    return $models.some((model) => model.peerID && model.id === id);
  });
  let localClassGroups = $derived(
    groupModelsByClass(visibleLocalModels).filter((group) => group.models.length > 0),
  );
  // Without categories (the Models page's "Categories" display option), one
  // list in the same order the Models page uses.
  let sortedLocalModels = $derived(
    [...visibleLocalModels].sort((a, b) => a.id.localeCompare(b.id, undefined, { numeric: true })),
  );

  function isGroupCollapsed(classId: string): boolean {
    return $modelsGroupsCollapsed[classId] === true;
  }

  function toggleGroup(classId: string): void {
    modelsGroupsCollapsed.update((groups) => {
      const next = { ...groups };
      if (next[classId]) {
        delete next[classId];
      } else {
        next[classId] = true;
      }
      return next;
    });
  }

  type DotColor = "grey" | "yellow" | "green";
  function statusDotColor(model: Model): DotColor {
    if (model.state === "ready") return "green";
    if (model.state === "starting" || model.state === "stopping") return "yellow";
    return "grey";
  }

  const dotClass: Record<DotColor, string> = {
    grey: "bg-muted-foreground/40",
    yellow: "bg-warning",
    green: "bg-success",
  };
</script>

{#snippet modelMenuItem(model: Model)}
  <Sidebar.MenuSubItem>
    <Sidebar.MenuSubButton
      isActive={$currentRoute === `/models/${encodeURIComponent(model.id)}`}
    >
      {#snippet child({ props })}
        <a href="/models/{encodeURIComponent(model.id)}" use:link {...props} title={model.id}>
          <!-- Peer models have no load state to show, and are listed under their peer. -->
          {#if model.peerID}
            <MiddleTruncate text={peerLocalModelID(model)} class="flex-1" />
          {:else}
            <span class={`size-2 shrink-0 rounded-full ${dotClass[statusDotColor(model)]}`}></span>
            <MiddleTruncate text={model.id} class="flex-1" />
          {/if}
        </a>
      {/snippet}
    </Sidebar.MenuSubButton>
  </Sidebar.MenuSubItem>
{/snippet}

{#snippet categoryGroupItem(classId: string, label: string, groupModels: Model[])}
  {@const open = !isGroupCollapsed(classId)}
  <li>
    <Collapsible.Root open={open} class="gap-0">
      <button
        type="button"
        class="flex h-7 w-full cursor-pointer min-w-0 items-center gap-2 rounded-md px-2 text-xs font-medium text-sidebar-foreground/70 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
        onclick={() => toggleGroup(classId)}
        aria-expanded={open}
      >
        <span class="flex size-4 shrink-0 items-center justify-center">
          <span
            class={`size-2 rounded-full ${sectionStatusDotColor(groupModels)}`}
            role="img"
            aria-label={`共 ${groupModels.length} 个模型，${groupModels.filter((m) => m.state === "ready").length} 个已就绪`}
          ></span>
        </span>
        <span class="flex-1 truncate text-left">{label}</span>
        <span class="text-sidebar-foreground/50 tabular-nums">{groupModels.length}</span>
        <ChevronRight class={`size-3.5 shrink-0 transition-transform ${open ? "rotate-90" : ""}`} aria-hidden="true" />
      </button>
      <Collapsible.Content>
        <Sidebar.MenuSub class="my-0.5">
          {#each groupModels as model (model.id)}
            {@render modelMenuItem(model)}
          {/each}
        </Sidebar.MenuSub>
      </Collapsible.Content>
    </Collapsible.Root>
  </li>
{/snippet}

<!-- A peer's folding heading row, aligned with the category labels under
     Models so peer IDs do not push their model names further right. -->
{#snippet peerHeading(peerID: string, count: number)}
  {@const key = `peer:${peerID}`}
  {@const open = !isGroupCollapsed(key)}
  <button
    type="button"
    class="flex h-7 w-full cursor-pointer min-w-0 items-center gap-2 rounded-md px-2 text-xs font-medium text-sidebar-foreground/70 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
    onclick={() => toggleGroup(key)}
    aria-expanded={open}
    aria-label={`展开或折叠节点 ${peerID}`}
  >
    <span class="size-4 shrink-0"></span>
    <span class="flex-1 truncate text-left">{peerID}</span>
    <span class="text-sidebar-foreground/50 tabular-nums">{count}</span>
    <ChevronRight class={`size-3.5 shrink-0 transition-transform ${open ? "rotate-90" : ""}`} aria-hidden="true" />
  </button>
{/snippet}

{#snippet peersMenuItem()}
  <Sidebar.MenuItem>
    <Collapsible.Root
      open={$peersMenuOpen}
      onOpenChange={(v) => peersMenuOpen.set(v)}
      class="gap-0"
    >
      <Sidebar.MenuButton isActive={peerModelRoute} tooltipContent="节点">
        {#snippet child({ props })}
          <a href="/models" use:link {...props}>
            <Network />
            <span>节点</span>
            <span class="text-sidebar-foreground/50 ml-auto text-xs tabular-nums">{visiblePeerModels.length}</span>
            <span
              class="transition-transform duration-200 {$peersMenuOpen ? 'rotate-90' : ''}"
              role="button"
              tabindex="0"
              aria-label="展开或折叠节点列表"
              onclick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                peersMenuOpen.update((v) => !v);
              }}
              onkeydown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  e.stopPropagation();
                  peersMenuOpen.update((v) => !v);
                }
              }}
            >
              <ChevronRight />
            </span>
          </a>
        {/snippet}
      </Sidebar.MenuButton>
      <Collapsible.Content>
        <ul class="m-0 flex min-w-0 flex-col gap-0.5 p-0">
          {#each peerGroups as group (group.peerID)}
            <li>
              <Collapsible.Root open={!isGroupCollapsed(`peer:${group.peerID}`)} class="gap-0">
                {@render peerHeading(group.peerID, group.models.length)}
                <Collapsible.Content>
                  <Sidebar.MenuSub class="my-0.5">
                    {#each group.models as model (model.id)}
                      {@render modelMenuItem(model)}
                    {/each}
                  </Sidebar.MenuSub>
                </Collapsible.Content>
              </Collapsible.Root>
            </li>
          {/each}
        </ul>
      </Collapsible.Content>
    </Collapsible.Root>
  </Sidebar.MenuItem>
{/snippet}

<!-- Sits below the inference-paused banner; see --banner-h in App.svelte. -->
<Sidebar.Root collapsible="icon" class="top-[var(--banner-h,0px)] h-[calc(100svh-var(--banner-h,0px))]">
  <Sidebar.Header class="border-b border-sidebar-border/60 px-2 py-2.5">
    <div class="flex items-center gap-2.5 px-1">
      <div class="bg-primary/12 text-primary flex size-7 shrink-0 items-center justify-center rounded-lg border border-primary/20">
        <ConnectionStatus />
      </div>
      <div class="min-w-0 flex-1 group-data-[collapsible=icon]:hidden">
        <h1
          contenteditable="true"
          title="点击可自定义面板标题"
          class="truncate rounded-md px-1 py-0.5 text-sm font-bold tracking-tight outline-none transition-colors hover:bg-sidebar-accent"
          onblur={handleBlur}
          onkeydown={handleKeyDown}
        >
          {$appTitle}
        </h1>
      </div>
    </div>
  </Sidebar.Header>

  <Sidebar.Content>
    <Sidebar.Group>
      <Sidebar.GroupLabel class="text-[11px] font-medium text-sidebar-foreground/45">
        运行与调度
      </Sidebar.GroupLabel>
      <Sidebar.GroupContent>
        <Sidebar.Menu class="gap-1">
          <Sidebar.MenuItem>
            <Sidebar.MenuButton isActive={$currentRoute === "/" || isActive("/activity", $currentRoute)} tooltipContent="请求活动">
              {#snippet child({ props })}
                <a href="/" use:link {...props}>
                  <Activity />
                  <span>请求活动</span>
                </a>
              {/snippet}
            </Sidebar.MenuButton>
          </Sidebar.MenuItem>

          <Sidebar.MenuItem>
            <Sidebar.MenuButton isActive={isActive("/playground", $currentRoute)} tooltipContent="在线测试">
              {#snippet child({ props })}
                <a href="/playground" use:link {...props}>
                  <FerrisWheel />
                  <span class={$playgroundActivity ? "activity-link" : ""}>在线测试</span>
                </a>
              {/snippet}
            </Sidebar.MenuButton>
          </Sidebar.MenuItem>

          <Sidebar.MenuItem>
            <Collapsible.Root
              open={$modelsMenuOpen}
              onOpenChange={(v) => modelsMenuOpen.set(v)}
              class="gap-0"
            >
              <Sidebar.MenuButton
                isActive={$currentRoute.startsWith("/models") && !peerModelRoute}
                tooltipContent="模型管理"
              >
                {#snippet child({ props })}
                  <a href="/models" use:link {...props}>
                    <Boxes />
                    <span>模型管理</span>
                    <span
                      class="ml-auto transition-transform duration-200 {$modelsMenuOpen ? 'rotate-90' : ''}"
                      role="button"
                      tabindex="0"
                      aria-label="展开或折叠模型列表"
                      onclick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        modelsMenuOpen.update((v) => !v);
                      }}
                      onkeydown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          e.stopPropagation();
                          modelsMenuOpen.update((v) => !v);
                        }
                      }}
                    >
                      <ChevronRight />
                    </span>
                  </a>
                {/snippet}
              </Sidebar.MenuButton>
              <Collapsible.Content>
                {#if $groupByClass}
                  <ul class="m-0 flex min-w-0 flex-col gap-0.5 p-0">
                    {#each localClassGroups as group (group.class)}
                      {@render categoryGroupItem(group.class, modelClassLabels[group.class], group.models)}
                    {/each}
                  </ul>
                {:else if sortedLocalModels.length > 0}
                  <Sidebar.MenuSub class="my-0.5">
                    {#each sortedLocalModels as model (model.id)}
                      {@render modelMenuItem(model)}
                    {/each}
                  </Sidebar.MenuSub>
                {/if}
              </Collapsible.Content>
            </Collapsible.Root>
          </Sidebar.MenuItem>

          {#if peerGroups.length > 0}
            {@render peersMenuItem()}
          {/if}

          {#if $tailcatStatus.enabled}
            <Sidebar.MenuItem>
              <Sidebar.MenuButton isActive={isActive("/tailcat", $currentRoute)} tooltipContent="Tailcat 组网">
                {#snippet child({ props })}
                  <a href="/tailcat" use:link {...props}>
                    <Cat />
                    <span>Tailcat 组网</span>
                  </a>
                {/snippet}
              </Sidebar.MenuButton>
            </Sidebar.MenuItem>
          {/if}
        </Sidebar.Menu>
      </Sidebar.GroupContent>
    </Sidebar.Group>

    <Sidebar.Group>
      <Sidebar.GroupLabel class="text-[11px] font-medium text-sidebar-foreground/45">
        运维与诊断
      </Sidebar.GroupLabel>
      <Sidebar.GroupContent>
        <Sidebar.Menu class="gap-1">
          <Sidebar.MenuItem>
            <Sidebar.MenuButton isActive={isActive("/logs", $currentRoute)} tooltipContent="运行日志">
              {#snippet child({ props })}
                <a href="/logs" use:link {...props}>
                  <ScrollText />
                  <span>运行日志</span>
                </a>
              {/snippet}
            </Sidebar.MenuButton>
          </Sidebar.MenuItem>

          {#if $performanceEnabled}
            <Sidebar.MenuItem>
              <Sidebar.MenuButton isActive={isActive("/performance", $currentRoute)} tooltipContent="性能监控">
                {#snippet child({ props })}
                  <a href="/performance" use:link {...props}>
                    <Gauge />
                    <span>性能监控</span>
                  </a>
                {/snippet}
              </Sidebar.MenuButton>
            </Sidebar.MenuItem>
          {/if}

          <Sidebar.MenuItem>
            <Sidebar.MenuButton isActive={isActive("/hardware", $currentRoute)} tooltipContent="硬件体检">
              {#snippet child({ props })}
                <a href="/hardware" use:link {...props}>
                  <Cpu />
                  <span>硬件体检</span>
                </a>
              {/snippet}
            </Sidebar.MenuButton>
          </Sidebar.MenuItem>
        </Sidebar.Menu>
      </Sidebar.GroupContent>
    </Sidebar.Group>
  </Sidebar.Content>

  <Sidebar.Footer>
    {#if $helpAgentEnabled}
      <Sidebar.Menu>
        <Sidebar.MenuItem>
          <Sidebar.MenuButton isActive={isActive("/help", $currentRoute)} tooltipContent="帮助">
            {#snippet child({ props })}
              <a href="/help" use:link {...props}>
                <CircleQuestionMark />
                <span class={$docsAgentStreaming ? "activity-link" : ""}>帮助</span>
              </a>
            {/snippet}
          </Sidebar.MenuButton>
        </Sidebar.MenuItem>
      </Sidebar.Menu>
    {/if}

    <div
      class="flex items-center justify-between gap-2 group-data-[collapsible=icon]:flex-col-reverse"
    >
      <Sidebar.MenuButton
        isActive={isActive("/settings", $currentRoute)}
        tooltipContent="设置"
      >
        {#snippet child({ props })}
          <a href="/settings" use:link {...props}>
            <Settings />
            <span>设置</span>
          </a>
        {/snippet}
      </Sidebar.MenuButton>
      <Button
        variant="ghost"
        size="icon"
        onclick={toggleTheme}
        title="切换显示模式（当前：{$themeMode === 'system' ? '跟随系统' : $themeMode === 'light' ? '浅色' : '深色'}）"
      >
        {#if $themeMode === "system"}
          <Monitor />
        {:else if $themeMode === "light"}
          <Sun />
        {:else}
          <Moon />
        {/if}
        <span class="sr-only">切换主题模式</span>
      </Button>
    </div>
  </Sidebar.Footer>
  <Sidebar.Rail />
</Sidebar.Root>
