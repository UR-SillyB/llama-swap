<script lang="ts">
	import { ArrowLeft } from "@lucide/svelte";
	import { Button } from "$lib/components/ui/button/index.js";
	import { cn } from "$lib/utils.js";
	import { goBack } from "../../stores/route";

	interface Props {
		/** Parent path used when there is no in-app route behind us. */
		fallback: string;
		class?: string;
	}

	let { fallback, class: className }: Props = $props();
</script>

<Button
	variant="outline"
	size="sm"
	class={cn("shrink-0", className)}
	aria-label="返回"
	onclick={() => goBack(fallback)}
>
	<ArrowLeft class="size-4" aria-hidden="true" />
	<span>返回</span>
</Button>
