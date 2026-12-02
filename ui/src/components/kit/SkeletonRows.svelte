<script lang="ts">
	import { Skeleton } from "$lib/components/ui/skeleton/index.js";
	import { cn } from "$lib/utils.js";

	interface Props {
		rows?: number;
		class?: string;
	}

	let { rows = 5, class: className }: Props = $props();
</script>

<!-- Table-row placeholders for a flush Panel body. -->
<div class={cn("flex flex-col", className)}>
	{#each Array.from({ length: rows }) as _, i (i)}
		<div class="flex h-10 items-center gap-4 border-b px-3">
			<Skeleton class="h-4 w-1/4" />
			<Skeleton class="h-4 flex-1" />
		</div>
	{/each}
</div>
