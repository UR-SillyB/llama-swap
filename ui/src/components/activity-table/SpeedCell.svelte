<script lang="ts">
  interface Props {
    speed: number;
    estimated?: boolean;
  }

  let { speed, estimated = false }: Props = $props();

  const tooltip = "llama-swap 按耗时推算（上游未上报速度）";
  let display = $derived(speed < 0 ? "未知" : `${speed.toFixed(2)} tok/s`);
</script>

{#if estimated && speed > 0}
  <span title={tooltip} class="tabular-nums">≈ {display}</span>
{:else}
  <span class="tabular-nums">{display}</span>
{/if}
