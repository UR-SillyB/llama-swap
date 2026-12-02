<script lang="ts">
  import { Loader2, Play, PowerOff } from "@lucide/svelte";
  import { Button } from "$lib/components/ui/button/index.js";
  import type { Model } from "../lib/types";
  import { inferencePaused, loadModel, unloadSingleModel } from "../stores/api";
  import { pendingLoads } from "../stores/modelLoad";
  import { toast } from "../stores/toast";

  interface Props {
    model: Model;
    /** Kept for existing call sites: sm uses a smaller icon, md the row icon. */
    size?: "md" | "sm";
    /** Detail headers use a labeled button; list rows stay icon-only. */
    showLabel?: boolean;
  }

  let { model, size = "md", showLabel = false }: Props = $props();

  let controller: AbortController | null = null;
  let unloading = $state(false);

  const pending = $derived($pendingLoads[model.id] === true);
  const busy = $derived(model.state === "starting" || model.state === "stopping");
  const pausedLoad = $derived($inferencePaused && model.state !== "ready" && !pending);
  const displayName = $derived(model.name || model.id);
  const iconSize = $derived(size === "sm" ? "size-3.5" : "size-4");

  function setPending(value: boolean): void {
    pendingLoads.update((loads) => {
      const next = { ...loads };
      if (value) next[model.id] = true;
      else delete next[model.id];
      return next;
    });
  }

  async function startLoad(): Promise<void> {
    if (pending || busy || pausedLoad) return;
    const current = new AbortController();
    controller = current;
    setPending(true);
    try {
      await loadModel(model.id, current.signal);
      if (current.signal.aborted) toast.info(`已取消加载模型 ${displayName}`);
      else toast.success(`已加载模型 ${displayName}`);
    } catch (error) {
      toast.error(`加载模型 ${displayName} 失败：${error instanceof Error ? error.message : String(error)}`);
    } finally {
      if (controller === current) {
        controller = null;
        setPending(false);
      }
    }
  }

  function handleClick(): void {
    // One model unloads directly: the next request reloads it, so only the
    // "unload everything" action in the page header asks for confirmation.
    if (model.state === "ready") {
      void unload();
      return;
    }
    if (pending) {
      controller?.abort();
      return;
    }
    void startLoad();
  }

  async function unload(): Promise<void> {
    if (unloading) return;
    unloading = true;
    try {
      await unloadSingleModel(model.id);
      toast.success(`已卸载模型 ${displayName}`);
    } catch (error) {
      toast.error(`卸载模型 ${displayName} 失败：${error instanceof Error ? error.message : String(error)}`);
    } finally {
      unloading = false;
    }
  }

  $effect(() => {
    return () => {
      if (controller) {
        controller.abort();
        controller = null;
        setPending(false);
      }
    };
  });

  const label = $derived(
    model.state === "ready"
      ? "卸载模型"
      : pending
        ? "取消加载"
        : model.state === "stopping"
          ? "停止中"
          : model.state === "starting"
            ? "加载中"
            : "加载模型",
  );
  const title = $derived(
    pausedLoad
      ? "推理已暂停，恢复后才能加载模型"
      : model.state === "ready"
        ? `卸载模型 ${displayName}`
        : pending
          ? `取消加载模型 ${displayName}`
          : `加载模型 ${displayName}`,
  );
</script>

{#if showLabel}
  <Button variant="outline" size="sm" disabled={busy || pausedLoad || unloading} onclick={handleClick} {title}>
    {#if pending || busy || unloading}
      <Loader2 class="animate-spin" />
    {:else if model.state === "ready"}
      <PowerOff />
    {:else}
      <Play />
    {/if}
    {label}
  </Button>
{:else}
  <Button
    variant="ghost"
    size="icon-sm"
    disabled={busy || pausedLoad || unloading}
    onclick={handleClick}
    {title}
    aria-label={`${label} ${displayName}`}
  >
    {#if pending || busy || unloading}
      <Loader2 class="{iconSize} animate-spin" />
    {:else if model.state === "ready"}
      <PowerOff class={iconSize} />
    {:else}
      <Play class={iconSize} />
    {/if}
  </Button>
{/if}
