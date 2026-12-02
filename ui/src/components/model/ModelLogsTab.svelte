<script lang="ts">
  import { Loader2 } from "@lucide/svelte";
  import { streamModelLog } from "../../stores/modelLogs";
  import LogPanel from "../LogPanel.svelte";
  import { StatusBadge } from "../kit/index.js";
  import { connectionState } from "../../stores/theme";

  interface Props {
    modelId: string;
    active?: boolean;
  }

  let { modelId, active = true }: Props = $props();

  let logData = $state("");
  let connecting = $state(true);

  // The stream is subscribed only while this tab is active. Its store owns
  // reconnect backoff, the 60s-hidden cutoff and abort on cleanup.
  $effect(() => {
    if (!active || !modelId) return;
    logData = "";
    connecting = true;
    const store = streamModelLog(modelId);
    const unsubscribe = store.subscribe((value) => {
      logData = value;
      if (value) connecting = false;
    });
    return () => {
      connecting = false;
      unsubscribe();
    };
  });
</script>

<div class="flex min-h-[60vh] flex-col gap-2">
  <div class="flex flex-wrap items-center justify-between gap-2">
    <div class="flex items-center gap-2">
      <h2 class="text-sm font-semibold">运行日志</h2>
      {#if connecting && active}
        <Loader2 class="text-muted-foreground size-3.5 animate-spin" aria-label="正在连接日志流" />
      {/if}
    </div>
    {#if $connectionState === "disconnected"}
      <StatusBadge tone="neutral" size="sm">数据可能已过期</StatusBadge>
    {/if}
  </div>
  <div class="min-h-[60vh] flex-1">
    <LogPanel id={`model-${modelId}`} title="模型日志" {logData} />
  </div>
</div>
