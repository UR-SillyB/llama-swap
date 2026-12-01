<script lang="ts">
  import { formatSpeed } from "../../lib/format";

  interface Props {
    speed: number;
    estimated?: boolean;
  }

  let { speed, estimated = false }: Props = $props();

  const tooltip = "llama-swap 按耗时推算（上游未上报速度）";
</script>

{#if estimated && speed > 0}
  <span title={tooltip}>≈ {formatSpeed(speed)}</span>
{:else}
  {formatSpeed(speed)}
{/if}
