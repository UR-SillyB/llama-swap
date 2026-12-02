<script lang="ts">
  import { Loader2 } from "@lucide/svelte";
  import type { Snippet } from "svelte";
  import { get } from "svelte/store";
  import { Panel, StatusBadge } from "../kit/index.js";
  import { collapsedSections } from "../../stores/modelDisplay";

  interface Props {
    sectionId: string;
    title: string;
    count: number;
    /** Ready models in the section; shown next to the count when there are any. */
    readyCount?: number;
    description?: string;
    stale?: boolean;
    refreshing?: boolean;
    actions?: Snippet;
    children: Snippet;
  }

  let {
    sectionId,
    title,
    count,
    readyCount = 0,
    description,
    stale = false,
    refreshing = false,
    // The header snippet below is itself named "actions", so alias the prop
    // to keep both readable.
    actions: headerActions,
    children,
  }: Props = $props();

  // Panel's own storageKey persists one boolean per key. The models page has
  // always kept all sections in models-dash-collapsed-sections, so adapt the
  // bindable open state to that existing record instead of introducing keys.
  // svelte-ignore state_referenced_locally
  let open = $state(!get(collapsedSections)[sectionId]);

  $effect(() => {
    const shouldCollapse = !open;
    const isCollapsed = $collapsedSections[sectionId] === true;
    if (shouldCollapse === isCollapsed) return;
    collapsedSections.update((sections) => {
      const next = { ...sections };
      if (shouldCollapse) next[sectionId] = true;
      else delete next[sectionId];
      return next;
    });
  });
</script>

<Panel {title} {description} collapsible bind:open flush>
  {#snippet actions()}
    <span class="text-muted-foreground text-xs tabular-nums" title={readyCount ? `共 ${count} 个模型，${readyCount} 个已就绪` : undefined}>
      {count} 个{#if readyCount}<span class="text-success-fg"> · {readyCount} 就绪</span>{/if}
    </span>
    {#if stale}
      <StatusBadge tone="neutral" size="sm">数据可能已过期</StatusBadge>
    {/if}
    {#if refreshing}
      <Loader2 class="text-muted-foreground size-3.5 animate-spin" aria-label="刷新中" />
    {/if}
    {@render headerActions?.()}
  {/snippet}
  {@render children()}
</Panel>
