<script lang="ts">
  import { connectionState } from "../stores/theme";

  interface Props {
    showLabel?: boolean;
  }

  let { showLabel = false }: Props = $props();

  let eventStatusColor = $derived.by(() => {
    switch ($connectionState) {
      case "connected":
        return "bg-emerald-500";
      case "connecting":
        return "bg-amber-500";
      case "disconnected":
      default:
        return "bg-rose-500";
    }
  });

  const stateLabels: Record<string, string> = {
    connected: "服务已连接",
    connecting: "正在连接",
    disconnected: "连接已断开",
  };

  let label = $derived(stateLabels[$connectionState] ?? "未知状态");
  let tooltipText = $derived(`事件流: ${label}`);
</script>

{#if showLabel}
  <div
    class="inline-flex items-center gap-1.5 rounded-full border border-border/80 bg-card px-2.5 py-1 text-xs font-medium text-muted-foreground shadow-2xs"
    title={tooltipText}
  >
    <span class="relative flex size-2 shrink-0">
      {#if $connectionState === "connected" || $connectionState === "connecting"}
        <span class="absolute inline-flex h-full w-full animate-ping rounded-full {eventStatusColor} opacity-55"></span>
      {/if}
      <span class="relative inline-flex size-2 rounded-full {eventStatusColor}"></span>
    </span>
    <span class="hidden md:inline">{label}</span>
  </div>
{:else}
  <div class="flex items-center" title={tooltipText}>
    <span class="relative flex size-2.5 shrink-0">
      {#if $connectionState === "connected" || $connectionState === "connecting"}
        <span class="absolute inline-flex h-full w-full animate-ping rounded-full {eventStatusColor} opacity-50"></span>
      {/if}
      <span class="relative inline-flex size-2.5 rounded-full {eventStatusColor}"></span>
    </span>
  </div>
{/if}
