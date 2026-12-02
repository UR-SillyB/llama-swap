<script lang="ts">
  import { CopyButton } from "./kit/index.js";
  import { cn } from "$lib/utils.js";

  interface Props {
    value: string;
    class?: string;
  }

  let { value, class: className }: Props = $props();
</script>

<span class={cn("inline-flex max-w-full items-center gap-0.5", className)}>
  <span class="min-w-0 break-all font-mono" title={value}>{value}</span>
  <CopyButton text={value} label={`复制 ${value}`} size="icon-xs" />
</span>
