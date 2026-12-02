<script lang="ts">
  import {
    Activity,
    ArrowUpRight,
    Ellipsis,
    MessageSquare,
    Pin,
    PinOff,
    RotateCcw,
    ScrollText,
  } from "@lucide/svelte";
  import { Button } from "$lib/components/ui/button/index.js";
  import * as DropdownMenu from "$lib/components/ui/dropdown-menu/index.js";
  import type { Model } from "../../lib/types";
  import { modelServerPath } from "../../lib/modelUtils";

  interface Props {
    model: Model;
    /** Detail headers expose pin/reset; list rows expose navigation links. */
    detail?: boolean;
    pinning?: boolean;
    resetting?: boolean;
    onpin?: () => void;
    onreset?: () => void;
  }

  let {
    model,
    detail = false,
    pinning = false,
    resetting = false,
    onpin,
    onreset,
  }: Props = $props();

  const encodedId = $derived(encodeURIComponent(model.id));
  // Peer models have no local upstream process to open, so the entry is
  // hidden for them ("只显示打开上游（如果适用）", ui-redesign 7.3).
  const canOpenUpstream = $derived(!model.peerID);
  const canReset = $derived.by(() => {
    if (model.peerID) return false;
    const until = model.breaker_until ? Date.parse(model.breaker_until) : Number.NaN;
    const tripped = Boolean(model.breaker_until) && (Number.isNaN(until) || until > Date.now());
    return tripped || Boolean(model.start_error) || (model.crashes_10m ?? 0) > 0;
  });
  // Detail menus hold pin/reset/upstream only; peers have none of those.
  const hasMenu = $derived(!detail || !model.peerID || canReset || canOpenUpstream);
</script>

{#if hasMenu}
  <DropdownMenu.Root>
    <DropdownMenu.Trigger>
      {#snippet child({ props })}
        <Button
          {...props}
          variant="ghost"
          size="icon-sm"
          aria-label={detail ? "更多模型操作" : `模型 ${model.name || model.id} 的更多操作`}
          title="更多操作"
        >
          <Ellipsis class="size-4" />
        </Button>
      {/snippet}
    </DropdownMenu.Trigger>
    <DropdownMenu.Content align="end" class="min-w-44">
      {#if !detail}
        <DropdownMenu.Item>
          {#snippet child({ props })}
            <a {...props} href="#/activity?model={encodedId}">
              <Activity />查看请求
            </a>
          {/snippet}
        </DropdownMenu.Item>
        <DropdownMenu.Item>
          {#snippet child({ props })}
            <a {...props} href="#/models/{encodedId}?tab=logs">
              <ScrollText />查看日志
            </a>
          {/snippet}
        </DropdownMenu.Item>
        <DropdownMenu.Item>
          {#snippet child({ props })}
            <a {...props} href="#/playground?tab=chat&model={encodedId}">
              <MessageSquare />在线测试
            </a>
          {/snippet}
        </DropdownMenu.Item>
        {#if canOpenUpstream || canReset}
          <DropdownMenu.Separator />
        {/if}
      {:else}
        <DropdownMenu.Item disabled={pinning} onSelect={() => onpin?.()}>
          {#if model.pinned}<PinOff />取消固定{:else}<Pin />固定模型{/if}
        </DropdownMenu.Item>
        {#if canReset}
          <DropdownMenu.Item disabled={resetting} onSelect={() => onreset?.()}>
            <RotateCcw />重置熔断
          </DropdownMenu.Item>
        {/if}
        {#if canOpenUpstream}
          <DropdownMenu.Separator />
        {/if}
      {/if}

      {#if canOpenUpstream}
        <DropdownMenu.Item>
          {#snippet child({ props })}
            <a {...props} href={modelServerPath(model.id)} target="_blank" rel="noopener noreferrer">
              <ArrowUpRight />打开上游
            </a>
          {/snippet}
        </DropdownMenu.Item>
      {/if}

      {#if !detail && canReset}
        <DropdownMenu.Item disabled={resetting} onSelect={() => onreset?.()}>
          <RotateCcw />重置熔断
        </DropdownMenu.Item>
      {/if}
    </DropdownMenu.Content>
  </DropdownMenu.Root>
{/if}
