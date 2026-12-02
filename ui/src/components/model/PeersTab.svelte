<script lang="ts">
  import { Globe, RefreshCw } from "@lucide/svelte";
  import { Button } from "$lib/components/ui/button/index.js";
  import { createResource } from "../../lib/resource";
  import { apiUrl } from "../../lib/apiPath";
  import type { Model, PeerStatus } from "../../lib/types";
  import { groupModelsByPeer } from "../../lib/modelUtils";
  import { refreshPeer } from "../../stores/api";
  import { connectionState } from "../../stores/theme";
  import { toast } from "../../stores/toast";
  import { EmptyState, ErrorState, InlineAlert, Panel, SkeletonRows } from "../kit/index.js";
  import ModelGroupPanel from "./ModelGroupPanel.svelte";
  import ModelRow from "./ModelRow.svelte";
  import { filterModels, type ModelStatusFilter } from "./modelFilters";

  interface Props {
    models: Model[];
    search: string;
    statusFilter: ModelStatusFilter;
    showCapabilities: boolean;
  }

  let { models, search, statusFilter, showCapabilities }: Props = $props();

  // This component is mounted only by the active 节点 tab. The resource's
  // subscription therefore starts/stops the 10s poll with tab visibility;
  // createResource separately pauses it while the document is hidden.
  const peersResource = createResource<PeerStatus[]>(
    "models-dash-peers",
    async (signal) => {
      const response = await fetch(apiUrl("/api/peers"), { signal });
      if (!response.ok) throw new Error(`获取节点状态失败：HTTP ${response.status}`);
      return (await response.json()) as PeerStatus[];
    },
    { staleMs: 10_000, pollMs: 10_000 },
  );

  let refreshingPeers = $state<Record<string, boolean>>({});
  let refreshedPeers = $state<Record<string, PeerStatus>>({});

  const peers = $derived.by(() => {
    const map = new Map<string, PeerStatus>();
    for (const peer of $peersResource.data ?? []) map.set(peer.id, peer);
    for (const [id, peer] of Object.entries(refreshedPeers)) map.set(id, peer);
    return map;
  });
  const filteredModels = $derived(filterModels(models, search, statusFilter));
  const hasFilter = $derived(Boolean(search.trim()) || statusFilter !== "all");
  const groups = $derived.by(() => {
    const result = groupModelsByPeer(filteredModels);
    const known = new Set(result.map((group) => group.peerID));
    if (!hasFilter) {
      for (const id of peers.keys()) {
        if (!known.has(id)) result.push({ peerID: id, models: [] });
      }
    }
    return result.sort((a, b) => a.peerID.localeCompare(b.peerID, undefined, { numeric: true }));
  });

  function refreshTitle(peerID: string): string {
    const catalog = peers.get(peerID)?.catalog;
    if (!catalog) return "无动态模型规则；该节点的模型直接列在配置文件中";
    const parts = ["刷新该节点的模型列表"];
    if (catalog.fetchedAt) parts.push(`上次获取：${new Date(catalog.fetchedAt).toLocaleString()}`);
    if (catalog.lastError) parts.push(`最近错误：${catalog.lastError}`);
    return parts.join("\n");
  }

  async function handleRefreshPeer(peerID: string): Promise<void> {
    if (refreshingPeers[peerID]) return;
    refreshingPeers = { ...refreshingPeers, [peerID]: true };
    try {
      const status = await refreshPeer(peerID);
      refreshedPeers = { ...refreshedPeers, [peerID]: status };
      toast.success(`已刷新节点 ${peerID} 的模型列表`);
    } catch (error) {
      toast.error(`刷新节点 ${peerID} 失败：${error instanceof Error ? error.message : String(error)}`);
      await peersResource.refresh(true);
    } finally {
      const { [peerID]: _, ...rest } = refreshingPeers;
      refreshingPeers = rest;
    }
  }
</script>

{#if $peersResource.loading && !$peersResource.data}
  <Panel title="节点" flush><SkeletonRows rows={4} /></Panel>
{:else if $peersResource.error && !$peersResource.data}
  <Panel title="节点">
    <ErrorState
      message={$peersResource.error.message}
      onretry={() => void peersResource.refresh(true)}
    />
  </Panel>
{:else}
  {#if $peersResource.error}
    <InlineAlert tone="warning" title="节点状态刷新失败" description={$peersResource.error.message}>
      {#snippet action()}
        <Button variant="outline" size="sm" onclick={() => void peersResource.refresh(true)}>重试</Button>
      {/snippet}
    </InlineAlert>
  {/if}

  {#if groups.length === 0}
    <Panel title="节点">
      <EmptyState
        icon={Globe}
        title={hasFilter ? "没有匹配的节点模型" : "暂无节点"}
        description={hasFilter
          ? "调整搜索词或状态筛选后再试。"
          : "在配置文件中添加 peers 后，节点及其模型会显示在这里。"}
      />
    </Panel>
  {:else}
    <div class="flex flex-col gap-4">
      {#each groups as group (group.peerID)}
        {@const peer = peers.get(group.peerID)}
        {@const refreshError = peer?.catalog?.lastError}
        <ModelGroupPanel
          sectionId={`peer:${group.peerID}`}
          title={group.peerID}
          count={group.models.length}
          description={peer?.catalog ? "动态模型目录" : "配置中的远端模型"}
          stale={$connectionState === "disconnected"}
          refreshing={$peersResource.refreshing || refreshingPeers[group.peerID]}
        >
          {#snippet actions()}
            <Button
              variant="ghost"
              size="icon-sm"
              onclick={() => handleRefreshPeer(group.peerID)}
              disabled={refreshingPeers[group.peerID] || !peer?.catalog}
              title={refreshTitle(group.peerID)}
              aria-label={`刷新节点 ${group.peerID} 的模型列表`}
            >
              <RefreshCw class={refreshingPeers[group.peerID] ? "size-3.5 animate-spin" : "size-3.5"} />
            </Button>
          {/snippet}

          {#if refreshError}
            <div class="border-b p-3">
              <InlineAlert tone="destructive" title="节点目录刷新失败" description={refreshError} />
            </div>
          {/if}
          {#if group.models.length === 0}
            <EmptyState
              title="该节点暂无模型"
              description={peer?.catalog
                ? "使用右上角的刷新按钮重新获取模型列表。"
                : "该节点的模型直接来自配置文件，当前没有可见模型。"}
            />
          {:else}
            <div class="divide-y divide-border">
              {#each group.models as model (model.id)}
                <ModelRow {model} {showCapabilities} />
              {/each}
            </div>
          {/if}
        </ModelGroupPanel>
      {/each}
    </div>
  {/if}
{/if}
