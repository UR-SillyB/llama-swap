<script lang="ts">
	import type { Snippet } from "svelte";
	import { cn } from "$lib/utils.js";
	import StatusBadge from "./kit/StatusBadge.svelte";

	interface Props {
		class?: string;
		children: Snippet;
	}

	let { class: className, children }: Props = $props();
</script>

<!-- Kept as a backwards-compatible alias of StatusBadge tone="neutral". -->
<StatusBadge tone="neutral" class={cn(className)}>
	{@render children()}
</StatusBadge>
