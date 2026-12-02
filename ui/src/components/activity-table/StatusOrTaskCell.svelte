<script lang="ts">
  import { httpStatusBadgeClass, taskBadgeClass, taskLabel } from "../../lib/localize";

  interface Props {
    kind: "status" | "task";
    value: string | number | undefined;
  }

  let { kind, value }: Props = $props();
</script>

{#if kind === "status"}
  {@const code = typeof value === "number" ? value : Number(value)}
  {#if code > 0}
    <span class={`inline-flex items-center rounded-full border px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums ${httpStatusBadgeClass(code)}`}>
      {code}
    </span>
  {:else}
    <span class="text-muted-foreground">-</span>
  {/if}
{:else}
  {@const raw = typeof value === "string" ? value : ""}
  {#if raw}
    <span class={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium ${taskBadgeClass(raw)}`}>
      {taskLabel(raw)}
    </span>
  {:else}
    <span class="text-muted-foreground">-</span>
  {/if}
{/if}
