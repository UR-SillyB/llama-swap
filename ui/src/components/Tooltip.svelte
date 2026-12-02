<script lang="ts">
  import { CircleHelp } from "@lucide/svelte";
  import * as Tooltip from "$lib/components/ui/tooltip/index.js";

  interface Props {
    content: string;
  }

  let { content }: Props = $props();
</script>

<Tooltip.Root>
  <Tooltip.Trigger
    class="inline-flex cursor-help items-center rounded-sm align-middle text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
    aria-label={content}
  >
    <CircleHelp class="size-3.5" aria-hidden="true" />
  </Tooltip.Trigger>
  <Tooltip.Content>{content}</Tooltip.Content>
</Tooltip.Root>
