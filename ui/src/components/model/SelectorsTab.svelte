<script lang="ts">
  import { link } from "svelte-spa-router";
  import { Loader2, Workflow } from "@lucide/svelte";
  import type { Model } from "../../lib/types";
  import { selectorStrategyLabel } from "../../lib/localize";
  import { EmptyState, ErrorState, Panel, SkeletonRows, Tag } from "../kit/index.js";
  import { matchesModelSearch } from "./modelFilters";

  interface Props {
    models: Model[];
    search: string;
    loading?: boolean;
    refreshing?: boolean;
    error?: Error;
    onretry?: () => void;
  }

  let { models, search, loading = false, refreshing = false, error, onretry }: Props = $props();

  const filtered = $derived(models.filter((model) => matchesModelSearch(model, search)));
</script>

<Panel title="选择器" flush>
  {#snippet actions()}
    <span class="text-muted-foreground text-xs tabular-nums">{filtered.length} 个</span>
    {#if refreshing}
      <Loader2 class="text-muted-foreground size-3.5 animate-spin" aria-label="刷新中" />
    {/if}
  {/snippet}

  {#if loading && models.length === 0}
    <SkeletonRows rows={3} />
  {:else if error && models.length === 0}
    <ErrorState message={error.message} {onretry} />
  {:else if filtered.length === 0}
    <EmptyState
      icon={Workflow}
      title={search ? "没有匹配的选择器" : "暂无选择器"}
      description={search
        ? "调整搜索词后再试。"
        : "在配置文件中添加 selectors 后，调度选择器会显示在这里。"}
    />
  {:else}
    <div class="divide-y divide-border">
      {#each filtered as selector (selector.id)}
        <div class="flex min-h-14 flex-col gap-2 px-3 py-2 hover:bg-accent/50 md:flex-row md:items-center md:gap-3">
          <div class="min-w-0 flex-1">
            <div class="truncate text-sm font-medium" title={selector.name || selector.id}>
              {selector.name || selector.id}
            </div>
            <div class="text-muted-foreground mt-0.5 truncate font-mono text-xs" title={selector.id}>
              {selector.id}
            </div>
            {#if selector.description}
              <div class="text-muted-foreground mt-0.5 truncate text-xs" title={selector.description}>
                {selector.description}
              </div>
            {/if}
          </div>

          <div class="flex min-w-0 flex-1 flex-wrap items-center gap-x-1 gap-y-1 text-xs">
            <span class="text-muted-foreground shrink-0">目标模型</span>
            {#if selector.targets?.length}
              {#each selector.targets as target, i (target)}
                {#if i > 0}<span class="text-muted-foreground">,</span>{/if}
                <a
                  href="/models/{encodeURIComponent(target)}"
                  use:link
                  class="text-link focus-visible:ring-ring/50 rounded-sm font-mono break-all outline-none hover:underline focus-visible:ring-2"
                >
                  {target}
                </a>
              {/each}
            {:else}
              <span class="text-muted-foreground">未配置</span>
            {/if}
          </div>

          <div class="flex shrink-0 flex-wrap items-center gap-1">
            {#if selector.strategy === "spillover" && selector.spillover}
              <Tag>溢出至 {selector.spillover}</Tag>
            {/if}
            {#if selector.strategy === "fit" && selector.noEvict}
              <Tag>禁止驱逐</Tag>
            {/if}
            <Tag>{selectorStrategyLabel(selector.strategy)}</Tag>
          </div>
        </div>
      {/each}
    </div>
  {/if}
</Panel>
