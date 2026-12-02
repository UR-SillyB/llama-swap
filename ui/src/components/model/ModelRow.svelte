<script lang="ts">
  import { link } from "svelte-spa-router";
  import { Pin, PinOff } from "@lucide/svelte";
  import { Button } from "$lib/components/ui/button/index.js";
  import { ModelStateBadge, StateDot, Tag } from "../kit/index.js";
  import ModelLoadButton from "../ModelLoadButton.svelte";
  import ModelActionsMenu from "./ModelActionsMenu.svelte";
  import type { Model } from "../../lib/types";
  import { listCapabilityBadges } from "../../lib/capabilities";
  import { modelStatus } from "../../lib/status";
  import { peerLocalModelID } from "../../lib/modelUtils";
  import { loadingMessage, loadingPercent } from "../../stores/modelLoad";
  import { pinModel, resetModelBreaker } from "../../stores/api";
  import { toast } from "../../stores/toast";

  interface Props {
    model: Model;
    showCapabilities?: boolean;
  }

  let { model, showCapabilities = true }: Props = $props();

  let pinning = $state(false);
  let resetting = $state(false);

  const status = $derived(modelStatus(model));
  const percent = $derived(loadingPercent(model));
  const message = $derived(loadingMessage(model));
  const badges = $derived(listCapabilityBadges(model));
  const encodedId = $derived(encodeURIComponent(model.id));
  const displayName = $derived(model.name || (model.peerID ? peerLocalModelID(model) : model.id));

  async function togglePin(): Promise<void> {
    if (pinning) return;
    pinning = true;
    try {
      const result = await pinModel(model.id, !model.pinned);
      toast.success(result.pinned ? `已固定模型 ${displayName}` : `已取消固定模型 ${displayName}`);
    } catch (error) {
      toast.error(`固定模型失败：${error instanceof Error ? error.message : String(error)}`);
    } finally {
      pinning = false;
    }
  }

  async function resetBreaker(): Promise<void> {
    if (resetting) return;
    resetting = true;
    try {
      await resetModelBreaker(model.id);
      toast.success(`已重置模型 ${displayName} 的熔断状态`);
    } catch (error) {
      toast.error(`重置熔断失败：${error instanceof Error ? error.message : String(error)}`);
    } finally {
      resetting = false;
    }
  }
</script>

<!-- content-visibility keeps long category lists cheap to lay out. -->
<div class="group relative isolate h-14 hover:bg-accent/50 [content-visibility:auto] [contain-intrinsic-size:auto_3.5rem]">
  <!-- An overlay link keeps the whole row navigable without nesting buttons
       inside an anchor. The action area above it opts back into pointer events. -->
  <a
    href="/models/{encodedId}"
    use:link
    class="focus-visible:ring-ring/50 absolute inset-0 z-0 rounded-none outline-none focus-visible:ring-2 focus-visible:ring-inset"
    aria-label="查看模型 {displayName}"
  >
    <span class="sr-only">查看模型 {displayName}</span>
  </a>

  <div class="pointer-events-none relative z-[1] flex h-full items-center gap-3 px-3">
    <StateDot tone={status.tone} pulse={model.state === "starting" || model.state === "stopping"} label={status.label} />

    <div class="min-w-0 flex-1">
      <div class="flex min-w-0 items-center gap-1.5">
        <span class="truncate text-sm font-medium" title={displayName}>{displayName}</span>
        <ModelStateBadge {model} size="sm" class="shrink-0" />
        {#if model.pinned}
          <Tag class="hidden px-1.5 md:inline-flex">已固定</Tag>
        {/if}
        {#if model.unlisted}
          <Tag class="hidden px-1.5 lg:inline-flex">未列出</Tag>
        {/if}
      </div>
      <div class="mt-0.5 flex min-w-0 items-center gap-1 text-xs">
        <span class="text-muted-foreground max-w-[55%] truncate font-mono" title={model.id}>{model.id}</span>
        {#if message || model.start_error}
          <span
            class={model.start_error && !message ? "text-destructive-fg truncate" : "text-muted-foreground truncate"}
            title={message || model.start_error}
          >
            · {message || model.start_error}
          </span>
        {:else if model.aliases?.length}
          <span class="text-muted-foreground hidden truncate md:inline" title={model.aliases.join(", ")}>
            · 别名 {model.aliases.join(", ")}
          </span>
        {/if}
      </div>
    </div>

    {#if showCapabilities && badges.length > 0}
      <div class="hidden max-w-56 shrink-0 items-center justify-end gap-1 overflow-hidden lg:flex">
        {#each badges.slice(0, 3) as badge (badge.key)}
          <Tag class="shrink-0 px-1.5">{badge.label}</Tag>
        {/each}
        {#if badges.length > 3}
          <Tag class="shrink-0 px-1.5">+{badges.length - 3}</Tag>
        {/if}
      </div>
    {/if}

    {#if !model.peerID}
      <span class="text-muted-foreground hidden shrink-0 text-xs whitespace-nowrap tabular-nums xl:inline">
        端口 {model.port ?? "—"}{#if model.ttl} · {#if model.state === "ready" && model.idle_ms !== undefined}空闲 {Math.floor(model.idle_ms / 1000)}/{model.ttl}s{:else}TTL {model.ttl} s{/if}{/if} · 冷启动 {model.cold_loads ?? 0}
      </span>
    {/if}

    <div class="pointer-events-auto relative z-10 flex shrink-0 items-center gap-0.5">
      {#if !model.peerID}
        <Button
          variant="ghost"
          size="icon-sm"
          class={model.pinned ? "text-primary" : "text-muted-foreground"}
          disabled={pinning}
          onclick={togglePin}
          title={model.pinned ? "取消固定模型（允许按 TTL 自动卸载）" : "固定模型（防止自动卸载）"}
          aria-label={model.pinned ? `取消固定模型 ${displayName}` : `固定模型 ${displayName}`}
        >
          {#if model.pinned}<Pin class="size-3.5" />{:else}<PinOff class="size-3.5" />{/if}
        </Button>
      {/if}
      <ModelActionsMenu {model} {resetting} onreset={resetBreaker} />
      {#if !model.peerID}
        <ModelLoadButton {model} />
      {/if}
    </div>
  </div>

  {#if model.state === "starting"}
    <!-- Progress only animates while work is actually in flight. -->
    <div class="bg-muted pointer-events-none absolute inset-x-0 bottom-0 z-[2] h-0.5" aria-hidden="true">
      {#if percent !== undefined}
        <div class="bg-warning h-full transition-[width] duration-500" style:width="{percent}%"></div>
      {:else}
        <div class="bg-warning h-full w-full animate-pulse"></div>
      {/if}
    </div>
  {/if}
</div>
