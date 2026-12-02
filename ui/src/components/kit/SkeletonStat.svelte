<script lang="ts">
	import { Skeleton } from "$lib/components/ui/skeleton/index.js";
	import { cn } from "$lib/utils.js";

	interface Props {
		class?: string;
	}

	let { class: className }: Props = $props();
</script>

<!-- Same footprint as a StatCard: label line + value line. -->
<div class={cn("bg-card rounded-xl border p-4", className)}>
	<Skeleton class="h-3 w-16" />
	<Skeleton class="mt-2.5 h-8 w-24" />
</div>
