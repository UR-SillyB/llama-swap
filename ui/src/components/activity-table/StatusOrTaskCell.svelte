<script lang="ts">
  import { taskLabel } from "../../lib/localize";
  import { httpStatusTone } from "../../lib/status";
  import { StatusBadge } from "../kit/index.js";

  interface Props {
    kind: "status" | "task";
    value: string | number | undefined;
  }

  let { kind, value }: Props = $props();
</script>

{#if kind === "status"}
  {@const code = typeof value === "number" ? value : Number(value)}
  {#if code > 0}
    <StatusBadge tone={httpStatusTone(code)} size="sm" class="font-mono tabular-nums">
      {code}
    </StatusBadge>
  {:else}
    <span class="text-muted-foreground">-</span>
  {/if}
{:else}
  {@const raw = typeof value === "string" ? value : ""}
  {#if raw}
    <StatusBadge tone="neutral" size="sm">{taskLabel(raw)}</StatusBadge>
  {:else}
    <span class="text-muted-foreground">-</span>
  {/if}
{/if}
