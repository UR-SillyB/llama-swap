<script lang="ts">
  import { link } from "svelte-spa-router";
  import { Layers, Loader2 } from "@lucide/svelte";
  import { Button } from "$lib/components/ui/button/index.js";
  import type { Model, Profile } from "../../lib/types";
  import { activeProfile, models, pendingProfileSwitch, setActiveProfile } from "../../stores/api";
  import { modelStatus } from "../../lib/status";
  import { toast } from "../../stores/toast";
  import { EmptyState, Panel, SkeletonRows, StateDot, StatusBadge, Tag } from "../kit/index.js";
  import ModelGroupPanel from "./ModelGroupPanel.svelte";
  import ModelLoadButton from "../ModelLoadButton.svelte";

  interface Props {
    profiles: Profile[];
    search: string;
    loading?: boolean;
  }

  let { profiles, search, loading = false }: Props = $props();

  function mappings(profile: Profile): [string, string][] {
    return Object.entries(profile.pins ?? {}).sort(([a], [b]) =>
      a.localeCompare(b, undefined, { numeric: true }),
    );
  }

  function matches(profile: Profile): boolean {
    const query = search.trim().toLocaleLowerCase();
    if (!query) return true;
    const mappingsText = mappings(profile).flat().join(" ");
    return `${profile.id} ${profile.description} ${mappingsText}`.toLocaleLowerCase().includes(query);
  }

  function findModel(id: string): Model | undefined {
    return $models.find((model) => model.id === id) ?? $models.find((model) => model.aliases?.includes(id));
  }

  const filtered = $derived(profiles.filter(matches));

  async function toggleProfile(profile: Profile): Promise<void> {
    const active = profile.id === $activeProfile;
    try {
      await setActiveProfile(active ? null : profile.id);
      toast.success(active ? `已停用配置方案 ${profile.id}` : `已启用配置方案 ${profile.id}`);
    } catch (error) {
      toast.error(`切换配置方案失败：${error instanceof Error ? error.message : String(error)}`);
    }
  }
</script>

{#if loading && profiles.length === 0}
  <Panel title="配置方案" flush><SkeletonRows rows={3} /></Panel>
{:else if filtered.length === 0}
  <Panel title="配置方案">
    <EmptyState
      icon={Layers}
      title={search ? "没有匹配的配置方案" : "暂无配置方案"}
      description={search
        ? "调整搜索词后再试。"
        : "在配置文件中添加 profiles 后，可在这里启用方案并管理模型映射。"}
    />
  </Panel>
{:else}
  {#if !$activeProfile && !search}
    <div class="text-muted-foreground flex items-center gap-2 text-xs">
      <StatusBadge tone="neutral">未启用</StatusBadge>
      启用配置方案后，将按其模型映射处理请求。
    </div>
  {/if}
  <div class="flex flex-col gap-4">
    {#each filtered as profile (profile.id)}
      {@const active = profile.id === $activeProfile}
      {@const entries = mappings(profile)}
      <ModelGroupPanel
        sectionId={`profile:${profile.id}`}
        title={profile.id}
        description={profile.description}
        count={entries.length}
      >
        {#snippet actions()}
          {#if active}<StatusBadge tone="success" size="sm">当前启用</StatusBadge>{/if}
          <Button
            variant={active ? "ghost" : "outline"}
            size="sm"
            disabled={$pendingProfileSwitch !== undefined}
            onclick={() => toggleProfile(profile)}
            title={active ? "停用此配置方案" : "启用此配置方案"}
          >
            {#if $pendingProfileSwitch === profile.id || (active && $pendingProfileSwitch === null)}
              <Loader2 class="size-3.5 animate-spin" />
            {/if}
            {active ? "停用方案" : "启用方案"}
          </Button>
        {/snippet}

        {#if entries.length === 0}
          <EmptyState
            title="暂无模型映射"
            description="在配置方案的 pins 中添加“模型 ID → 目标模型”映射后，会显示在这里。"
          />
        {:else}
          <div class="divide-y divide-border">
            {#each entries as [modelID, target] (modelID)}
              {@const targetModel = target ? findModel(target) : undefined}
              <div class="flex min-h-14 flex-wrap items-center gap-2 px-3 py-2 hover:bg-accent/50 sm:flex-nowrap sm:gap-3">
                {#if targetModel}
                  {@const targetStatus = modelStatus(targetModel)}
                  <StateDot tone={targetStatus.tone} label={targetStatus.label} />
                {:else}
                  <StateDot tone="neutral" label="目标模型未知" />
                {/if}
                <span class="max-w-full truncate font-mono text-sm font-medium sm:max-w-[40%]" title={modelID}>
                  {modelID}
                </span>
                <span class="text-muted-foreground text-xs" aria-hidden="true">→</span>
                {#if target}
                  <a
                    href="/models/{encodeURIComponent(target)}"
                    use:link
                    class="text-link focus-visible:ring-ring/50 min-w-0 flex-1 truncate rounded-sm font-mono text-sm outline-none hover:underline focus-visible:ring-2"
                    title={target}
                  >
                    {target}
                  </a>
                  {#if active && targetModel && !targetModel.peerID}
                    <ModelLoadButton model={targetModel} />
                  {/if}
                {:else}
                  <Tag>已禁用</Tag>
                {/if}
              </div>
            {/each}
          </div>
        {/if}
      </ModelGroupPanel>
    {/each}
  </div>
{/if}
